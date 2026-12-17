// Document parsing belongs on the backend.
// Planned libraries: PyMuPDF for PDF, python-docx for DOCX, Python for TXT.
export const supportedDocumentTypes = [".pdf", ".docx", ".txt"] as const;
