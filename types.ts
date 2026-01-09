export interface ReferenceExample {
  id: string;
  imageBase64: string;
  transcription: string;
  description: string; // e.g., "Kurent 1850"
}

export interface KnowledgeItem {
  id: string;
  filename: string;
  content: string;
  wordCount: number;
}

export interface TranslationResult {
  transcription: string;
  translation: string;
  notes: string;
}

export enum ProcessingStatus {
  IDLE = 'IDLE',
  PROCESSING = 'PROCESSING',
  SUCCESS = 'SUCCESS',
  ERROR = 'ERROR'
}

export interface AnalysisSettings {
  sourceLanguage: string;
  targetLanguage: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: Date;
}