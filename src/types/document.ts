export type SupportedDocument = "pdf" | "docx" | "txt" | "image";

export interface UploadedDocument {
  id: string;
  filename: string;
  type: SupportedDocument;
  status: "uploaded" | "processing" | "pending_review" | "failed";
}
