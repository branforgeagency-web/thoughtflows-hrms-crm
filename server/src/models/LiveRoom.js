import mongoose from 'mongoose';

// What happens inside a live room (class, demo, interview or meeting): lock, rules, waiting room,
// groups, polls and each person's activity. `room` is the LiveKit name of the main room; the
// rooms of the groups are "<room>--g<n>". One small document per person / vote, so 50 students
// answering at the same moment never overwrite each other.
const roomSchema = new mongoose.Schema({
  room: { type: String, required: true, unique: true },
  locked: { type: Boolean, default: false }, // nobody new can join
  waitingRoom: { type: Boolean, default: false }, // the host lets each person in
  allow: { // what people who are not hosts may do
    mic: { type: Boolean, default: true },
    video: { type: Boolean, default: true },
    share: { type: Boolean, default: true },
    chat: { type: Boolean, default: true },
    files: { type: Boolean, default: false }
  },
  spotlight: { type: String, default: '' },
  groups: {
    open: { type: Boolean, default: false },
    endsAt: { type: Date, default: null },
    list: { type: [{ _id: false, n: Number, name: String, members: [String] }], default: [] }
  }
}, { timestamps: true });

const personSchema = new mongoose.Schema({
  room: { type: String, required: true },
  identity: { type: String, required: true },
  name: { type: String, default: '' },
  state: { type: String, enum: ['in', 'waiting', 'admitted', 'denied', 'removed'], default: 'in' },
  coHost: { type: Boolean, default: false },
  help: { type: Boolean, default: false }, // asked for the trainer from a group
  seenAt: { type: Date, default: Date.now },
  // Activity, sent by each person's own screen about once a minute (seconds / counts)
  inSec: { type: Number, default: 0 },
  onScreenSec: { type: Number, default: 0 },
  talkSec: { type: Number, default: 0 },
  camSec: { type: Number, default: 0 },
  chats: { type: Number, default: 0 },
  hands: { type: Number, default: 0 },
  reactions: { type: Number, default: 0 }
}, { timestamps: true });
personSchema.index({ room: 1, identity: 1 }, { unique: true });

const pollSchema = new mongoose.Schema({
  room: { type: String, required: true, index: true },
  question: { type: String, required: true },
  options: { type: [String], default: [] },
  correct: { type: Number, default: -1 }, // quiz: the right option; -1 = a poll
  open: { type: Boolean, default: true },
  shared: { type: Boolean, default: false } // results shown to everyone
}, { timestamps: true });

const voteSchema = new mongoose.Schema({
  poll: { type: String, required: true },
  room: { type: String, required: true, index: true },
  identity: { type: String, required: true },
  name: { type: String, default: '' },
  choice: { type: Number, required: true }
}, { timestamps: true });
voteSchema.index({ poll: 1, identity: 1 }, { unique: true });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);
export const LiveRoom = model('LiveRoom', roomSchema);
export const LiveRoomPerson = model('LiveRoomPerson', personSchema);
export const LiveRoomPoll = model('LiveRoomPoll', pollSchema);
export const LiveRoomVote = model('LiveRoomVote', voteSchema);
