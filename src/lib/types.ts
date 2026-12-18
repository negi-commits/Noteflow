export type PointStatus = "pending" | "kept" | "deleted";
export type NoteSource = "voice" | "manual" | "meeting";

export interface NotePoint {
  id: string;
  content: string;
  status: PointStatus;
  sort_order: number;
}

export interface Note {
  id: string;
  title: string;
  source: NoteSource;
  original_transcript: string;
  edited_transcript: string;
  summary: string;
  created_at: string;
  updated_at: string;
  points: NotePoint[];
}

export interface Reminder {
  id: string;
  reminder_time: string;
  offset_label: string;
  status: string;
  sent_at: string | null;
}

export type MeetingStatus = "scheduled" | "completed" | "cancelled";

export interface Meeting {
  id: string;
  title: string;
  description: string;
  start_time: string;
  end_time: string | null;
  timezone: string;
  location: string;
  meeting_link: string;
  status: MeetingStatus;
  created_at: string;
  reminders: Reminder[];
}

export interface UpcomingReminder {
  id: string;
  meetingId: string;
  meetingTitle: string;
  reminderTime: string;
  meetingStart: string;
  label: string;
}

// Local draft (IndexedDB). Mirrors the voice-capture workflow.
export type WorkflowStage = "subject" | "recording" | "transcript" | "review" | "done";

export interface DraftPoint {
  id: string;
  content: string;
  status: PointStatus;
}

// A meeting the AI heard in the recording ("let's meet Monday at 4"), waiting
// for the user to approve (schedule + 15-min reminder) or decline.
export interface SuggestedMeeting {
  id: string;
  title: string;
  start_time: string; // ISO with offset
  time_given: boolean; // false = no time was said; 10:00 was assumed
  status: "pending" | "approved" | "declined";
  meetingId?: string; // set once scheduled
}

export interface Draft {
  id: string;
  subject: string;
  meetings?: SuggestedMeeting[];
  meetingDate: string;
  meetingTime: string;
  participants: string;
  category: string;
  description: string;
  workflowStage: WorkflowStage;
  transcript: string;
  editedTranscript: string;
  points: DraftPoint[];
  hasAudio: boolean;
  lastSavedAt: string;
}
