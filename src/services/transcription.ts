// TODO: Connect the server-side OpenAI transcription API.
// Keep API keys on the server. Never expose secret keys in browser code.
export async function transcribeAudio(_file: File): Promise<string> {
  throw new Error("Audio transcription has not been connected yet.");
}
