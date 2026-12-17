export interface Recording {
  id: string;
  filename?: string;
  durationSeconds: number;
  status: "recording" | "processing" | "pending_review" | "failed";
  transcript?: string;
  createdAt: string;
}
