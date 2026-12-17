export type NoteStatus = "draft" | "pending_review" | "approved" | "rejected";

export interface Note {
  id: string;
  title: string;
  content: string;
  summary?: string;
  status: NoteStatus;
  createdAt: string;
  updatedAt: string;
}
