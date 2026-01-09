import React, { useState, useRef, useEffect } from 'react';
import { Icons } from './components/Icons';
import { ReferenceManager } from './components/ReferenceManager';
import { analyzeManuscript, performQuickOCR } from './services/geminiService';
import { ReferenceExample, TranslationResult, ProcessingStatus, KnowledgeItem } from './types';
import { ChatBot } from './components/ChatBot';

const App: React.FC = () => {
  // --- STATE ---
  const [images, setImages] = useState<string[]>([]);
  const [currentImageIndex, setCurrentImageIndex] = useState<number>(0);
  
  // Initialize from LocalStorage if available
  const [references, setReferences] = useState<ReferenceExample[]>(() => {
    const saved = localStorage.getItem('paleoLingua_references');
    return saved ? JSON.parse(saved) : [];
  });
  
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeItem[]>(() => {
    const saved = localStorage.getItem('paleoLingua_knowledgeBase');
    return saved ? JSON.parse(saved) : [];
  });
  
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [status, setStatus] = useState<ProcessingStatus>(ProcessingStatus.IDLE);
  const [errorMsg, setErrorMsg] = useState<string>('');
  
  const [additionalInstructions, setAdditionalInstructions] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'transcription' | 'translation' | 'notes'>('transcription');
  const [showReferences, setShowReferences] = useState(false);
  
  // Camera State
  const [showCamera, setShowCamera] = useState(false);
  const [isLiveScanning, setIsLiveScanning] = useState(false);
  const [liveOverlayText, setLiveOverlayText] = useState('');
  const [isScanningFrame, setIsScanningFrame] = useState(false);

  const [showSaveSuccess, setShowSaveSuccess] = useState(false);

  // Languages
  const [sourceLang, setSourceLang] = useState('Kurent (Němčina)');
  const [targetLang, setTargetLang] = useState('Moderní Čeština');

  // Refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scanIntervalRef = useRef<number | null>(null);

  // --- PERSISTENCE EFFECTS ---
  useEffect(() => {
    localStorage.setItem('paleoLingua_references', JSON.stringify(references));
  }, [references]);

  useEffect(() => {
    localStorage.setItem('paleoLingua_knowledgeBase', JSON.stringify(knowledgeBase));
  }, [knowledgeBase]);

  // --- HANDLERS ---

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const newImages: string[] = [];
      let processedCount = 0;
      
      Array.from(e.target.files).forEach((file: File) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          newImages.push(reader.result as string);
          processedCount++;
          if (processedCount === e.target.files!.length) {
            setImages(prev => [...prev, ...newImages]);
            if (images.length === 0) setCurrentImageIndex(0);
            setResult(null);
            setStatus(ProcessingStatus.IDLE);
          }
        };
        reader.readAsDataURL(file);
      });
    }
  };

  const removeImage = (index: number) => {
    const newImages = images.filter((_, i) => i !== index);
    setImages(newImages);
    if (currentImageIndex >= newImages.length) {
      setCurrentImageIndex(Math.max(0, newImages.length - 1));
    }
    setResult(null);
  };

  const handleProcess = async () => {
    if (images.length === 0) return;

    setStatus(ProcessingStatus.PROCESSING);
    setErrorMsg('');
    setResult(null);
    setShowSaveSuccess(false);

    try {
      const currentImgBase64 = images[currentImageIndex].split(',')[1];
      
      const data = await analyzeManuscript(
        currentImgBase64, 
        references,
        knowledgeBase,
        additionalInstructions,
        sourceLang,
        targetLang
      );
      
      setResult(data);

      // --- AUTO-LEARNING: SAVE TO DATABASE ---
      // We automatically add the result to the KnowledgeBase so the AI learns from it for the next request.
      const timestamp = new Date().toLocaleString();
      const contentStr = `--- CONTEXT FROM PREVIOUS TRANSLATION ---\nTRANSKRIPCE (${sourceLang}):\n${data.transcription}\n\nPŘEKLAD (${targetLang}):\n${data.translation}\n\nPOZNÁMKY:\n${data.notes || 'Žádné'}`;
      
      const newKnowledgeItem: KnowledgeItem = {
        id: Date.now().toString(),
        filename: `Auto-Learning: ${timestamp}`,
        content: contentStr,
        wordCount: contentStr.split(/\s+/).filter(w => w.length > 0).length
      };
      
      setKnowledgeBase(prev => [...prev, newKnowledgeItem]);
      setShowSaveSuccess(true);
      
      // Hide success message after 5 seconds
      setTimeout(() => setShowSaveSuccess(false), 5000);

      setStatus(ProcessingStatus.SUCCESS);
    } catch (err) {
      console.error(err);
      setStatus(ProcessingStatus.ERROR);
      setErrorMsg("Nastala chyba při analýze dokumentu. Zkuste to prosím znovu.");
    }
  };

  const downloadReport = () => {
    if (!result) return;

    const content = `PALEO LINGUA REPORT
Datum: ${new Date().toLocaleDateString()}
Zdrojový jazyk: ${sourceLang}
Cílový jazyk: ${targetLang}
----------------------------------------

--- ORIGINÁLNÍ TRANSKRIPCE ---
${result.transcription}

--- PŘEKLAD ---
${result.translation}

--- POZNÁMKY ---
${result.notes || 'Žádné poznámky'}
`;

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `paleolingua_report_${Date.now()}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // --- CAMERA LOGIC ---
  const startCamera = async () => {
    setShowCamera(true);
    setLiveOverlayText('');
    setIsLiveScanning(false);
    
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Camera error:", err);
      alert("Nelze spustit kameru. Zkontrolujte oprávnění.");
      setShowCamera(false);
    }
  };

  const stopCamera = () => {
    if (scanIntervalRef.current) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setShowCamera(false);
    setIsLiveScanning(false);
    setLiveOverlayText('');
  };

  const captureImage = () => {
    if (videoRef.current) {
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(videoRef.current, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg');
        setImages(prev => [...prev, dataUrl]);
        // If this is the first image, set index
        if (images.length === 0) setCurrentImageIndex(0);
        stopCamera();
      }
    }
  };

  // --- LIVE OCR LOGIC ---
  const toggleLiveScan = () => {
    if (isLiveScanning) {
      // Stop scanning
      if (scanIntervalRef.current) {
        window.clearInterval(scanIntervalRef.current);
        scanIntervalRef.current = null;
      }
      setIsLiveScanning(false);
      setLiveOverlayText('');
    } else {
      // Start scanning
      setIsLiveScanning(true);
      scanIntervalRef.current = window.setInterval(async () => {
        if (!videoRef.current || isScanningFrame) return;

        setIsScanningFrame(true);
        try {
          // Capture frame
          const canvas = document.createElement('canvas');
          // Scale down for speed (OCR doesn't need 4K)
          const scale = 0.5;
          canvas.width = videoRef.current.videoWidth * scale;
          canvas.height = videoRef.current.videoHeight * scale;
          
          const ctx = canvas.getContext('2d');
          if (ctx) {
             ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
             const base64Data = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
             
             // API Call (Fire and forget style, but bounded by isScanningFrame)
             const text = await performQuickOCR(base64Data);
             if (text) setLiveOverlayText(text);
          }
        } catch (e) {
          console.error("Frame scan error", e);
        } finally {
          setIsScanningFrame(false);
        }
      }, 1500); // Scan every 1.5 seconds
    }
  };

  // Ensure camera stops if component unmounts
  useEffect(() => {
    return () => {
       if (scanIntervalRef.current) window.clearInterval(scanIntervalRef.current);
       stopCamera();
    };
  }, []);


  // --- RENDER ---

  return (
    <div className="min-h-screen flex flex-col text-stone-800 font-sans relative">
      
      {/* CAMERA OVERLAY */}
      {showCamera && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center">
          <div className="relative w-full h-full flex flex-col">
            <video 
              ref={videoRef} 
              autoPlay 
              playsInline 
              muted
              className="w-full h-full object-cover"
            />
            
            {/* Live Text Overlay */}
            {isLiveScanning && liveOverlayText && (
              <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 w-[80%] max-h-[40%] overflow-hidden">
                <div className="bg-black/60 backdrop-blur-md p-4 rounded-xl text-white text-center shadow-2xl border border-white/20 animate-fade-in">
                  <p className="font-serif text-lg md:text-2xl leading-relaxed text-amber-100 drop-shadow-md">
                    {liveOverlayText}
                  </p>
                </div>
              </div>
            )}

            {/* Scanning Indicator Line */}
            {isLiveScanning && (
               <div className="absolute top-0 left-0 w-full h-1 bg-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.8)] animate-scan-vertical pointer-events-none opacity-70"></div>
            )}
            
            {/* Camera Controls */}
            <div className="absolute bottom-0 left-0 right-0 p-8 flex justify-center items-center gap-8 bg-gradient-to-t from-black/90 via-black/50 to-transparent">
              <button 
                onClick={stopCamera}
                className="p-4 bg-white/10 rounded-full text-white backdrop-blur-sm hover:bg-white/20 transition-all border border-white/10"
              >
                <Icons.Close className="w-6 h-6" />
              </button>
              
              {/* Capture Button (Only if not live scanning) */}
              {!isLiveScanning && (
                <button 
                  onClick={captureImage}
                  className="p-1 rounded-full border-4 border-white/50 hover:border-white transition-all scale-100 hover:scale-105 active:scale-95"
                >
                  <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center">
                    <Icons.Capture className="w-8 h-8 text-stone-900" />
                  </div>
                </button>
              )}

              {/* Live Scan Toggle */}
               <button 
                onClick={toggleLiveScan}
                className={`p-4 rounded-full transition-all border ${
                  isLiveScanning 
                    ? 'bg-amber-600 text-white border-amber-400 shadow-[0_0_20px_rgba(217,119,6,0.5)]' 
                    : 'bg-white/10 text-white border-white/10 hover:bg-white/20'
                }`}
              >
                {isLiveScanning ? <Icons.Loading className="w-6 h-6 animate-spin" /> : <Icons.Scan className="w-6 h-6" />}
              </button>
              
              <div className="w-14" /> {/* Spacer for centering */}
            </div>

            <div className="absolute top-4 left-0 right-0 text-center px-4">
              <span className={`px-4 py-2 rounded-full text-sm backdrop-blur-md transition-colors ${
                isLiveScanning ? 'bg-amber-900/80 text-amber-100 border border-amber-500/50' : 'bg-black/50 text-white border border-white/10'
              }`}>
                {isLiveScanning ? 'Live OCR Aktivní - Zamiřte na text' : 'Namiřte kameru na rukopis'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-stone-900 text-amber-50 px-6 py-4 shadow-lg sticky top-0 z-20">
        <div className="max-w-7xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-700 rounded-lg">
              <Icons.Logo className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-wide">LinguaHelp</h1>
              <p className="text-xs text-stone-400 font-light">Inteligentní čtení historických rukopisů - Vytvořil Petr Tůma 2026</p>
            </div>
          </div>
          <button 
            onClick={() => setShowReferences(!showReferences)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-all ${
              showReferences ? 'bg-amber-700 text-white' : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
            }`}
          >
            <Icons.History className="w-4 h-4" />
            <span className="hidden sm:inline">Databáze Znalostí ({references.length + knowledgeBase.length})</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow p-4 md:p-6 max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-6 pb-24">
        
        {/* Left Panel: Inputs */}
        <div className={`${showReferences ? 'lg:col-span-5' : 'lg:col-span-6'} flex flex-col gap-4 transition-all duration-300`}>
          
          {/* Main Image Display */}
          <div className="bg-white rounded-xl shadow-sm border border-stone-200 overflow-hidden flex flex-col min-h-[400px]">
            <div className="p-3 border-b border-stone-100 flex justify-between items-center bg-stone-50">
              <h2 className="font-serif font-bold text-stone-700 flex items-center gap-2">
                <span className="bg-stone-200 text-stone-600 px-2 py-0.5 rounded text-xs">
                  {images.length > 0 ? `${currentImageIndex + 1} / ${images.length}` : '0 / 0'}
                </span>
                Zdroj
              </h2>
              <div className="flex gap-2">
                {images.length > 0 && (
                   <button onClick={() => removeImage(currentImageIndex)} className="text-red-400 hover:text-red-600">
                     <Icons.Delete className="w-4 h-4" />
                   </button>
                )}
                <button 
                  onClick={startCamera}
                  className="text-xs bg-stone-700 hover:bg-stone-800 text-white px-3 py-1.5 rounded flex items-center gap-1"
                >
                  <Icons.Camera className="w-3 h-3" /> Kamera
                </button>
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs bg-amber-700 hover:bg-amber-800 text-white px-3 py-1.5 rounded flex items-center gap-1"
                >
                  <Icons.Add className="w-3 h-3" /> Nahrát
                </button>
              </div>
              <input 
                type="file" 
                ref={fileInputRef} 
                className="hidden" 
                accept="image/*"
                multiple
                onChange={handleImageUpload}
              />
            </div>
            
            <div className="flex-grow bg-stone-100 flex items-center justify-center relative group min-h-[300px]">
              {images.length > 0 ? (
                <>
                  <button 
                    onClick={() => setCurrentImageIndex(i => Math.max(0, i - 1))}
                    disabled={currentImageIndex === 0}
                    className="absolute left-2 bg-black/30 hover:bg-black/50 text-white p-2 rounded-full disabled:opacity-0 transition-all z-10"
                  >
                    <Icons.ChevronLeft className="w-6 h-6" />
                  </button>
                  <img 
                    src={images[currentImageIndex]} 
                    alt="Manuscript" 
                    className="max-h-[500px] w-full object-contain"
                  />
                  <button 
                    onClick={() => setCurrentImageIndex(i => Math.min(images.length - 1, i + 1))}
                    disabled={currentImageIndex === images.length - 1}
                    className="absolute right-2 bg-black/30 hover:bg-black/50 text-white p-2 rounded-full disabled:opacity-0 transition-all z-10"
                  >
                    <Icons.ChevronRight className="w-6 h-6" />
                  </button>
                </>
              ) : (
                <div className="text-center p-10 w-full h-full flex flex-col items-center justify-center">
                  <div 
                    onClick={() => fileInputRef.current?.click()}
                    className="cursor-pointer hover:bg-stone-200/50 p-8 rounded-xl transition-colors mb-4"
                  >
                    <Icons.Quill className="w-16 h-16 text-stone-300 mb-4 mx-auto" />
                    <p className="text-stone-500 font-medium">Klikněte pro nahrání souboru</p>
                  </div>
                  
                  <div className="flex items-center gap-4 w-full justify-center">
                     <div className="h-px bg-stone-300 w-16"></div>
                     <span className="text-stone-400 text-xs uppercase">nebo</span>
                     <div className="h-px bg-stone-300 w-16"></div>
                  </div>

                  <button 
                    onClick={startCamera}
                    className="mt-4 flex items-center gap-2 bg-stone-800 text-white px-6 py-2 rounded-full hover:bg-stone-700 transition-all shadow-md"
                  >
                    <Icons.Camera className="w-5 h-5" />
                    Vyfotit rukopis
                  </button>
                </div>
              )}
            </div>

            {/* Thumbnail Strip */}
            {images.length > 1 && (
              <div className="h-20 bg-stone-50 border-t border-stone-200 flex gap-2 p-2 overflow-x-auto">
                {images.map((img, idx) => (
                  <button 
                    key={idx}
                    onClick={() => setCurrentImageIndex(idx)}
                    className={`relative h-full aspect-[3/4] rounded overflow-hidden border-2 flex-shrink-0 ${
                      idx === currentImageIndex ? 'border-amber-600' : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={img} className="w-full h-full object-cover" alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Controls */}
          <div className="bg-white p-4 rounded-xl shadow-sm border border-stone-200">
            <div className="grid grid-cols-2 gap-4 mb-4">
               <div>
                 <label className="block text-xs font-bold text-stone-500 mb-1">Zdrojový Jazyk</label>
                 <select 
                   value={sourceLang} 
                   onChange={(e) => setSourceLang(e.target.value)}
                   className="w-full p-2 bg-stone-50 border border-stone-200 rounded text-sm focus:ring-1 focus:ring-amber-500 outline-none"
                 >
                   <option>Kurent (Němčina)</option>
                   <option>Latina</option>
                   <option>Švabach</option>
                   <option>Stará Čeština</option>
                   <option>Stará Řečtina</option>
                   <option>Sanskrt</option>
                   <option>Jiné (Automaticky)</option>
                 </select>
               </div>
               <div>
                 <label className="block text-xs font-bold text-stone-500 mb-1">Cílový Jazyk</label>
                 <select 
                   value={targetLang} 
                   onChange={(e) => setTargetLang(e.target.value)}
                   className="w-full p-2 bg-stone-50 border border-stone-200 rounded text-sm focus:ring-1 focus:ring-amber-500 outline-none"
                 >
                   <option>Moderní Čeština</option>
                   <option>English</option>
                   <option>Deutsch</option>
                 </select>
               </div>
            </div>

            <textarea
              className="w-full text-sm p-3 border border-stone-200 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none mb-3 resize-none bg-stone-50"
              rows={2}
              placeholder="Instrukce: např. 'Hledej jména narozených' nebo 'Vysvětli zkratky'..."
              value={additionalInstructions}
              onChange={(e) => setAdditionalInstructions(e.target.value)}
            />
            
            <button
              onClick={handleProcess}
              disabled={images.length === 0 || status === ProcessingStatus.PROCESSING}
              className={`w-full py-3 rounded-lg font-bold text-white flex items-center justify-center gap-2 shadow-md transition-all
                ${images.length === 0 || status === ProcessingStatus.PROCESSING 
                  ? 'bg-stone-400 cursor-not-allowed' 
                  : 'bg-gradient-to-r from-amber-700 to-amber-600 hover:from-amber-800 hover:to-amber-700 hover:shadow-lg'
                }`}
            >
              {status === ProcessingStatus.PROCESSING ? (
                <>
                  <Icons.Loading className="w-5 h-5 animate-spin" />
                  Zpracovávám...
                </>
              ) : (
                <>
                  <Icons.Translate className="w-5 h-5" />
                  Přeložit Stranu {currentImageIndex + 1}
                </>
              )}
            </button>
            {errorMsg && (
              <div className="mt-2 text-red-500 text-sm flex items-center gap-2 bg-red-50 p-2 rounded">
                <Icons.Error className="w-4 h-4" />
                {errorMsg}
              </div>
            )}
          </div>
        </div>

        {/* Middle Panel: Knowledge Base (Conditionally Visible) */}
        {showReferences && (
          <div className="lg:col-span-3 h-full animate-fade-in max-h-[calc(100vh-120px)] overflow-hidden">
            <ReferenceManager 
              references={references} 
              knowledgeBase={knowledgeBase}
              onAddReference={(ref) => setReferences(prev => [...prev, ref])} 
              onRemoveReference={(id) => setReferences(prev => prev.filter(r => r.id !== id))}
              onAddKnowledge={(item) => setKnowledgeBase(prev => [...prev, item])}
              onRemoveKnowledge={(id) => setKnowledgeBase(prev => prev.filter(k => k.id !== id))}
            />
          </div>
        )}

        {/* Right Panel: Output */}
        <div className={`${showReferences ? 'lg:col-span-4' : 'lg:col-span-6'} flex flex-col h-full`}>
          <div className="bg-white rounded-xl shadow-sm border border-stone-200 h-full flex flex-col overflow-hidden">
            
            {/* Tabs */}
            <div className="flex border-b border-stone-200 bg-stone-50">
              <button 
                onClick={() => setActiveTab('transcription')}
                className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'transcription' ? 'text-amber-700 bg-white border-t-2 border-t-amber-700' : 'text-stone-500 hover:text-stone-700'}`}
              >
                Originál
              </button>
              <button 
                onClick={() => setActiveTab('translation')}
                className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'translation' ? 'text-amber-700 bg-white border-t-2 border-t-amber-700' : 'text-stone-500 hover:text-stone-700'}`}
              >
                Překlad
              </button>
              <button 
                onClick={() => setActiveTab('notes')}
                className={`flex-1 py-3 text-sm font-semibold transition-colors ${activeTab === 'notes' ? 'text-amber-700 bg-white border-t-2 border-t-amber-700' : 'text-stone-500 hover:text-stone-700'}`}
              >
                Poznámky
              </button>
            </div>

            {/* Content */}
            <div className="flex-grow p-6 overflow-y-auto bg-stone-50/50">
              {status === ProcessingStatus.IDLE && !result && (
                <div className="h-full flex flex-col items-center justify-center text-stone-400">
                  <Icons.File className="w-12 h-12 mb-3 opacity-20" />
                  <p>Výsledek analýzy se zobrazí zde</p>
                </div>
              )}

              {status === ProcessingStatus.PROCESSING && (
                <div className="h-full flex flex-col items-center justify-center space-y-4">
                  <div className="w-12 h-12 border-4 border-amber-200 border-t-amber-700 rounded-full animate-spin"></div>
                  <div className="text-center">
                    <p className="text-stone-600 font-serif text-lg">Analyzuji historické písmo...</p>
                    <p className="text-xs text-stone-400 mt-1">Hledám vzory, aplikuji znalostní bázi...</p>
                  </div>
                </div>
              )}

              {result && (
                <div className="animate-fade-in-up">
                  {activeTab === 'transcription' && (
                    <div className="prose prose-stone max-w-none">
                      <p className="manuscript-font text-xl leading-relaxed whitespace-pre-line text-stone-800 border-l-4 border-stone-300 pl-4 bg-white p-4 shadow-sm rounded-r">
                        {result.transcription}
                      </p>
                    </div>
                  )}
                  {activeTab === 'translation' && (
                    <div className="prose prose-stone max-w-none">
                      <p className="font-sans text-lg leading-relaxed whitespace-pre-line text-stone-800 bg-white p-4 shadow-sm rounded border border-stone-100">
                        {result.translation}
                      </p>
                    </div>
                  )}
                  {activeTab === 'notes' && (
                    <div className="bg-yellow-50 p-4 rounded-lg border border-yellow-100">
                      <h4 className="text-amber-800 font-bold mb-2 flex items-center gap-2">
                        <Icons.Quill className="w-4 h-4" />
                        AI Poznámky & Analýza
                      </h4>
                      <p className="text-stone-700 text-sm whitespace-pre-line leading-relaxed">
                        {result.notes || "Žádné doplňující poznámky."}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            
            {/* Footer Status */}
            {result && (
              <div className="p-3 bg-stone-100 border-t border-stone-200 text-xs text-stone-500 flex justify-between items-center px-4">
                <div className="flex flex-col">
                   <div className="flex items-center gap-2">
                     <span className="font-semibold">Gemini 3.0 Pro</span>
                     {showSaveSuccess && (
                       <span className="text-green-600 font-bold flex items-center gap-1 animate-pulse">
                         <Icons.Success className="w-3 h-3" /> Uloženo do učení
                       </span>
                     )}
                   </div>
                   <span className="text-[10px] opacity-70">Context: {knowledgeBase.length} docs, {references.length} refs</span>
                </div>
                
                <button 
                  onClick={downloadReport}
                  className="flex items-center gap-2 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 px-3 py-1.5 rounded shadow-sm transition-colors font-medium"
                >
                  <Icons.Download className="w-3 h-3" />
                  Stáhnout Report
                </button>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Floating Chat Bot */}
      <ChatBot currentResult={result} />
    </div>
  );
};

export default App;