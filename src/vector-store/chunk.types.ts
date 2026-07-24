export interface StoredChunk {
  id: string;
  text: string;
  embedding: number[];
  metadata: {
    source: string;
    chunkIndex: number;
  };
}

export interface ScoredChunk {
  chunk: StoredChunk;
  score: number;
}
