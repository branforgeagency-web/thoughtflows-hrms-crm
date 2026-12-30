import mongoose from 'mongoose';

// A study PDF or a video of one topic (see SyllabusCourse.js). The bytes are never here:
//   upload  = file in the academy's private S3 bucket (storageKey)
//   link    = YouTube / Vimeo / Google Drive / direct https video link (url)
//   library = a file already in the LMS library (libraryId): attached, not copied
const topicContentSchema = new mongoose.Schema(
  {
    courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusCourse', required: true },
    moduleId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusModule', required: true },
    topicId: { type: mongoose.Schema.Types.ObjectId, ref: 'SyllabusTopic', required: true },
    kind: { type: String, enum: ['pdf', 'video'], required: true },
    source: { type: String, enum: ['upload', 'link', 'library'], required: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    storageKey: { type: String, default: '' },
    url: { type: String, default: '' },
    libraryId: { type: mongoose.Schema.Types.ObjectId, ref: 'TrainingMaterial', default: null },
    fileName: { type: String, default: '' },
    fileSize: { type: Number, default: 0 },
    durationSec: { type: Number, default: 0 }, // videos, when known
    allowDownload: { type: Boolean, default: false }, // PDFs only; study files are view-only unless allowed
    published: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    archivedAt: { type: Date, default: null },
    createdBy: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
  },
  { timestamps: true }
);

topicContentSchema.index({ topicId: 1, kind: 1, order: 1 });
topicContentSchema.index({ courseId: 1 });

export default mongoose.models.TopicContent || mongoose.model('TopicContent', topicContentSchema);
