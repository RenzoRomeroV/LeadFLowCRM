export interface TranscriptMessage {
  from: string;
  text: string;
}

export interface LandingLeadRow {
  id: string;
  contact_id: string | null;
  project: string;
  name: string;
  phone: string;
  email: string | null;
  transcript: TranscriptMessage[];
  ai_problem: string | null;
  ai_proposed_idea: string | null;
  wants_meeting: boolean;
  source_page: string | null;
  created_at: string;
}
