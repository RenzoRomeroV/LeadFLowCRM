export interface AppointmentRow {
  id: string;
  contact_id: string | null;
  client_name: string;
  client_email: string;
  client_phone: string | null;
  reason: string | null;
  start_at: string;
  end_at: string;
  status: "confirmed" | "cancelled" | "rescheduled";
  google_event_id: string | null;
  meet_link: string | null;
  reschedule_reason: string | null;
  cancel_reason: string | null;
  rescheduled_to_id: string | null;
}
