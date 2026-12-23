import mongoose from 'mongoose';

// A staff meeting in the ThoughtFlows Live Classroom (self-hosted LiveKit):
// a trainer's personal meeting, a team meeting, a 1:1 with a colleague, or a
// meeting with someone outside the app (guest link). Not tied to a batch.
const staffMeetingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['personal', 'team', 'one_on_one', 'other'], default: 'team' },
    agenda: { type: String, default: '' },
    // Host = the staff member who created it
    hostKey: { type: String, required: true }, // trainerId, or user id for non-trainers
    hostName: { type: String, default: '' },
    hostDepartment: { type: String, default: '' },
    hostBranch: { type: String, default: '' },
    // Co-hosts (Zoom-style): same powers as the host — start, end for all, make others host
    coHosts: { type: [{ key: String, name: String, by: String, at: Date }], default: [] },
    hostLog: { type: [{ at: { type: Date, default: Date.now }, by: String, text: String }], default: [] },
    scheduledAt: { type: Date, default: null }, // null = instant meeting
    durationMin: { type: Number, default: 60 },
    // Invited colleagues (trainers by trainerId; anyone else by name)
    invitees: {
      type: [{ key: { type: String, default: '' }, name: { type: String, default: '' }, branch: { type: String, default: '' } }],
      default: []
    },
    // Anyone with the link can join without logging in (enter their name and email id)
    allowGuests: { type: Boolean, default: true },
    joinCode: { type: String, required: true },
    roomName: { type: String, default: '' },
    status: { type: String, enum: ['scheduled', 'live', 'ended', 'cancelled'], default: 'scheduled' },
    startedAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    participants: {
      type: [{ key: String, name: String, email: { type: String, default: '' }, guest: { type: Boolean, default: false }, joinedAt: Date, lastJoinAt: Date, count: { type: Number, default: 1 } }],
      default: []
    },
    // Host settings while the meeting runs
    locked: { type: Boolean, default: false }, // nobody new can join
    allow: { // what people who are not hosts may do
      mic: { type: Boolean, default: true },
      video: { type: Boolean, default: true },
      share: { type: Boolean, default: true },
      chat: { type: Boolean, default: true }
    },
    spotlight: { type: String, default: '' }, // person shown large to everyone (room identity)
    removed: { type: [String], default: [] }, // taken out by the host: can't come back to this meeting
    notes: { type: String, default: '' }, // host's minutes / notes after the meeting
    // Manual recording — host clicks Record (never automatic). Watch only, no download.
    recording: {
      status: { type: String, default: '' }, // '' | starting | recording | processing | ready | failed
      egressId: { type: String, default: '' },
      key: { type: String, default: '' },
      startedAt: { type: Date, default: null },
      stoppedAt: { type: Date, default: null },
      readyAt: { type: Date, default: null },
      sizeBytes: { type: Number, default: 0 },
      startedBy: { type: String, default: '' },
      error: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

staffMeetingSchema.index({ joinCode: 1 }, { unique: true });
staffMeetingSchema.index({ hostKey: 1, scheduledAt: -1 });
staffMeetingSchema.index({ 'invitees.key': 1, scheduledAt: -1 });
staffMeetingSchema.index({ status: 1, startedAt: -1 });

export default mongoose.models.StaffMeeting || mongoose.model('StaffMeeting', staffMeetingSchema);
