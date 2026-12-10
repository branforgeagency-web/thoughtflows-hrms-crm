import React, { useEffect, useMemo, useRef, useState } from 'react';
import useFileToken from '../hooks/useFileToken';
import {
  Eye,
  Send,
  Star,
  UploadCloud,
  X,
  CheckCircle2,
  Download,
  Trash2,
  Search,
  Lock,
  Presentation,
  BookOpen,
  Folder,
  FolderPlus,
  FolderUp,
  FolderInput,
  ArrowLeft,
  Pencil,
  Users,
  UserCheck,
  Link2
} from 'lucide-react';
import {
  uploadTrainingMaterial,
  trainingMaterialFileUrl,
  pinTrainingMaterial,
  assignTrainingMaterial,
  deleteTrainingMaterial,
  moveTrainingMaterialFolder,
  getTrainingFolders,
  createTrainingFolder,
  renameTrainingFolder,
  deleteTrainingFolder,
  allocateTrainingMaterial,
  getTrainerSettings,
  convertTrainingMaterialHtml5,
  convertAllTrainingMaterialsHtml5
} from '../services/api';
import { isAmplifyStorageConfigured, uploadTrainingMaterialFile } from '../services/amplifyStorage';
import LmsMaterialViewer from './LmsMaterialViewer';

const CATEGORIES = [
  'General',
  'CPT Guidelines',
  'ICD-10-CM',
  'ICD-10-PCS',
  'HCPCS Level II',
  'E/M',
  'Anatomy & Physiology',
  'Billing & RCM',
  'Exam Practice',
  'Viva & Interview'
];
// Hard ceiling for one file. Every material is stored in the academy's AWS S3
// bucket — the database only ever holds the metadata row plus the S3 key. There
// is deliberately no base64/MongoDB fallback: the bytes never enter Mongo.
const MAX_MB = 400;

const formatSize = (bytes = 0) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const isPptMaterial = (m) => {
  const fmt = String(m?.fileFormat || '').toUpperCase();
  const name = String(m?.fileName || '').toLowerCase();
  const mime = String(m?.mimeType || '').toLowerCase();
  const isZipDeck = (fmt === 'ZIP' || name.endsWith('.zip')) && Boolean(m?.html5Status || m?.html5Prefix);
  return fmt === 'PPT' || fmt === 'PPTX' || name.endsWith('.ppt') || name.endsWith('.pptx') || mime.includes('presentation') || mime.includes('powerpoint') || isZipDeck;
};

const formatBadgeStyle = (m) => {
  const fmt = String(m?.fileFormat || '').toUpperCase();
  if (fmt === 'CANVA') return 'bg-violet-100 text-violet-800 border-violet-200';
  if (fmt === 'PPT' || fmt === 'PPTX') return 'bg-amber-100 text-amber-800 border-amber-200';
  if ((fmt === 'ZIP' || String(m?.fileName || '').toLowerCase().endsWith('.zip')) && (m?.html5Status === 'ready')) return 'bg-teal-100 text-teal-800 border-teal-200';
  if (fmt === 'PDF') return 'bg-rose-100 text-rose-700 border-rose-200';
  if (['PNG', 'JPG', 'JPEG', 'WEBP'].includes(fmt)) return 'bg-sky-100 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

const trainerKey = (t = {}) => String(t.trainerId || t.name || '').trim();
const allocationCount = (m) => (m?.allocatedTrainers || []).length;

function inferCanManage(currentUser = {}) {
  const tr = String(currentUser.trainerRole || '').toLowerCase();
  const role = String(currentUser.role || '').toLowerCase();
  const dept = String(currentUser.department || '').toLowerCase();
  if (tr === 'tl' || tr === 'trainer' || tr === 'part_time') return false;
  if (/\bteam lead\b|\btl\b/.test(role)) return false;
  if (['admin', 'leadership'].includes(dept) || ['admin', 'super admin'].includes(role)) return true;
  if (tr === 'head' || tr === 'manager') return true;
  if (/head|manager|chief/.test(role)) return true;
  return false;
}

// LMS Teaching Library — Head of Department & Manager upload PPTs and course materials
// and allocate each file to specific trainers. Team Leads and Trainers only see the
// files allocated to them (filtered on the server), view-only (no delete / no download).
export default function TrainingLibraryMaterials({
  currentUser = {},
  batches = [],
  materials = [],
  trainers: trainersProp,
  canManage: canManageProp,
  onChanged
}) {
  useFileToken();
  const canManage = typeof canManageProp === 'boolean' ? canManageProp : inferCanManage(currentUser);

  const [activeTab, setActiveTab] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadCategory, setUploadCategory] = useState('General');
  const [uploadFolder, setUploadFolder] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadNote, setUploadNote] = useState('');
  const [uploading, setUploading] = useState(false);
  // Canva presentation link (animations play inside Canva, no PPT conversion)
  const [showCanva, setShowCanva] = useState(false);
  const [canvaTitle, setCanvaTitle] = useState('');
  const [canvaUrl, setCanvaUrl] = useState('');
  const [canvaSaving, setCanvaSaving] = useState(false);
  const [canvaError, setCanvaError] = useState('');
  const saveCanvaLink = async (e) => {
    e?.preventDefault?.();
    if (!canvaTitle.trim()) { setCanvaError('Give the presentation a title.'); return; }
    if (!/canva\.(com|link)\//i.test(canvaUrl)) { setCanvaError('Paste the Canva link (Share → Public view link).'); return; }
    setCanvaSaving(true);
    setCanvaError('');
    try {
      await uploadTrainingMaterial({
        title: canvaTitle.trim(),
        linkUrl: canvaUrl.trim(),
        description: uploadNote.trim(),
        category: uploadCategory,
        folder: uploadFolder,
        uploadedBy: currentUser.name,
        uploaderId: myId,
        branch: currentUser.branch || ''
      });
      flash(`Canva presentation "${canvaTitle.trim()}" added`);
      setCanvaTitle(''); setCanvaUrl(''); setShowCanva(false);
      if (onChanged) onChanged();
    } catch (err) {
      setCanvaError(err?.response?.data?.error || err.message || 'Could not save the Canva link');
    } finally {
      setCanvaSaving(false);
    }
  };
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [toast, setToast] = useState(null);
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);

  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState(null); // null = Root (All Folders view)
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolder, setRenamingFolder] = useState(null);
  const [renameFolderValue, setRenameFolderValue] = useState('');
  const [moveFor, setMoveFor] = useState(null);
  const [moveTargetFolder, setMoveTargetFolder] = useState('');

  const [viewer, setViewer] = useState(null);
  const [assignFor, setAssignFor] = useState(null);
  const [selectedBatches, setSelectedBatches] = useState([]);
  const [assignModule, setAssignModule] = useState('');
  const [assignNote, setAssignNote] = useState('');

  // Trainer allocation (Head / Manager only)
  const [trainerList, setTrainerList] = useState([]);
  const [allocateFor, setAllocateFor] = useState(null); // { materials: [...], label }
  const [allocSelected, setAllocSelected] = useState([]); // trainer keys
  const [allocSearch, setAllocSearch] = useState('');
  const [allocSaving, setAllocSaving] = useState(false);

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // ── Animated HTML5 copies of PowerPoints (made by the server on upload) ──
  const html5Busy = materials.some((m) => m.html5Status === 'pending' || m.html5Status === 'processing');
  useEffect(() => {
    if (!html5Busy || !onChanged) return undefined;
    const t = setInterval(() => onChanged(), 20000); // refresh status until conversions finish
    return () => clearInterval(t);
  }, [html5Busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleMakeAnimated = async (m) => {
    try {
      await convertTrainingMaterialHtml5(m._id);
      flash(`Preparing animated slides for "${m.title}"…`);
      if (onChanged) onChanged();
    } catch (err) {
      flash(err?.response?.data?.error || err.message || 'Could not start the conversion');
    }
  };
  const handleMakeAllAnimated = async () => {
    try {
      const r = await convertAllTrainingMaterialsHtml5();
      flash(r?.queued ? `Preparing animated slides for ${r.queued} presentation(s)…` : 'Every presentation already has animated slides.');
      if (onChanged) onChanged();
    } catch (err) {
      flash(err?.response?.data?.error || err.message || 'Could not start the conversion');
    }
  };
  const html5Badge = (m) => {
    const st = m.html5Status || '';
    const isZip = String(m?.fileName || '').toLowerCase().endsWith('.zip') || String(m?.fileFormat || '').toUpperCase() === 'ZIP';
    if (st === 'ready') return { text: isZip ? 'Interactive ✓' : 'Animated ✓', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', action: false };
    if (st === 'pending' || st === 'processing') return { text: 'Preparing slides…', cls: 'bg-amber-50 text-amber-700 border-amber-200', action: false };
    if (st === 'failed') return { text: 'Slide prep failed · Retry', cls: 'bg-rose-50 text-rose-700 border-rose-200', action: true, title: m.html5Error || '' };
    return { text: isZip ? 'Unpack slides' : 'Make animated', cls: 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100', action: true };
  };
  const myId = currentUser.id || currentUser._id || currentUser.trainerId || currentUser.name || '';

  const loadFolders = async () => {
    try {
      const list = await getTrainingFolders();
      setFolders(Array.isArray(list) ? list : []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadFolders();
  }, []);

  // Trainers the Head / Manager can allocate files to
  useEffect(() => {
    if (!canManage) return;
    const normalise = (list) => {
      const byKey = new Map();
      (Array.isArray(list) ? list : []).forEach((t) => {
        const trainerId = String(t.trainerId || t.id || '').trim();
        const name = String(t.trainerName || t.name || '').trim();
        if (!trainerId && !name) return;
        if (t.active === false) return;
        const entry = {
          trainerId,
          name: name || trainerId,
          email: String(t.email || '').trim(),
          role: t.role || t.trainerRole || '',
          branch: t.branchName || t.branch || ''
        };
        const key = trainerKey(entry);
        if (!byKey.has(key)) byKey.set(key, entry);
      });
      return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
    };
    if (Array.isArray(trainersProp) && trainersProp.length) {
      setTrainerList(normalise(trainersProp));
      return;
    }
    getTrainerSettings()
      .then((list) => setTrainerList(normalise(list)))
      .catch(() => setTrainerList([]));
  }, [canManage, trainersProp]);

  const openAllocate = (targetMaterials, label) => {
    if (!canManage || !targetMaterials.length) return;
    // Pre-tick trainers who already have every one of these files
    const counts = new Map();
    targetMaterials.forEach((m) =>
      (m.allocatedTrainers || []).forEach((a) => {
        const k = trainerKey(a);
        counts.set(k, (counts.get(k) || 0) + 1);
      })
    );
    setAllocSelected(Array.from(counts.entries()).filter(([, c]) => c === targetMaterials.length).map(([k]) => k));
    setAllocSearch('');
    setAllocateFor({ materials: targetMaterials, label });
  };

  const handleSaveAllocation = async () => {
    if (!allocateFor) return;
    const chosen = trainerList.filter((t) => allocSelected.includes(trainerKey(t)));
    // Keep allocations to trainers no longer in the list (e.g. inactive) only if still ticked
    setAllocSaving(true);
    try {
      for (const m of allocateFor.materials) {
        const keepUnknown = (m.allocatedTrainers || []).filter(
          (a) => allocSelected.includes(trainerKey(a)) && !trainerList.some((t) => trainerKey(t) === trainerKey(a))
        );
        await allocateTrainingMaterial(
          m._id,
          [...chosen, ...keepUnknown].map((t) => ({ trainerId: t.trainerId, name: t.name, email: t.email })),
          currentUser.name
        );
      }
      const n = allocateFor.materials.length;
      flash(
        chosen.length
          ? `${n === 1 ? `"${allocateFor.label}"` : `${n} files`} allocated to ${chosen.length} trainer${chosen.length === 1 ? '' : 's'}`
          : `${n === 1 ? `"${allocateFor.label}"` : `${n} files`} is now hidden from all trainers`
      );
      setAllocateFor(null);
      onChanged?.();
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not save allocation');
    }
    setAllocSaving(false);
  };

  // Merge DB folders with any folder names referenced on materials
  const allFolders = useMemo(() => {
    const byName = new Map();
    folders.forEach((f) => {
      if (f?.name) byName.set(f.name, f);
    });
    materials.forEach((m) => {
      const name = String(m.folder || '').trim();
      if (name && !byName.has(name)) {
        byName.set(name, { _id: null, name });
      }
    });
    return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [folders, materials]);

  const openFolder = (folderName) => {
    setActiveFolder(folderName);
    setUploadFolder(folderName || '');
    setActiveTab('All');
  };

  const handleCreateFolder = async (e) => {
    e?.preventDefault?.();
    const name = newFolderName.trim();
    if (!name) return;
    try {
      await createTrainingFolder({ name });
      setNewFolderName('');
      setShowNewFolderInput(false);
      await loadFolders();
      setUploadFolder(name);
      flash(`Folder "${name}" created`);
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not create folder');
    }
  };

  const handleRenameFolder = async (folder) => {
    const next = renameFolderValue.trim();
    if (!next || next === folder.name) {
      setRenamingFolder(null);
      return;
    }
    try {
      if (folder._id) {
        await renameTrainingFolder(folder._id, next);
      }
      if (activeFolder === folder.name) setActiveFolder(next);
      if (uploadFolder === folder.name) setUploadFolder(next);
      setRenamingFolder(null);
      await loadFolders();
      onChanged?.();
      flash(`Renamed folder to "${next}"`);
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not rename folder');
    }
  };

  const handleDeleteFolder = async (folder) => {
    const count = materials.filter((m) => (m.folder || '') === folder.name).length;
    const msg = count > 0
      ? `Delete folder "${folder.name}"? The ${count} file(s) inside will be moved to Root (not deleted).`
      : `Delete empty folder "${folder.name}"?`;
    if (!window.confirm(msg)) return;
    try {
      if (folder._id) {
        await deleteTrainingFolder(folder._id);
      }
      if (activeFolder === folder.name) setActiveFolder(null);
      if (uploadFolder === folder.name) setUploadFolder('');
      await loadFolders();
      onChanged?.();
      flash(`Folder "${folder.name}" deleted`);
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not delete folder');
    }
  };

  const handleMoveMaterial = async () => {
    if (!moveFor) return;
    try {
      await moveTrainingMaterialFolder(moveFor._id, moveTargetFolder.trim());
      setMoveFor(null);
      await loadFolders();
      onChanged?.();
      flash(moveTargetFolder.trim() ? `Moved to "${moveTargetFolder.trim()}"` : 'Moved to Root');
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not move file');
    }
  };

  const ALLOWED_EXTS = new Set([
    'ppt', 'pptx', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt',
    'png', 'jpg', 'jpeg', 'webp', 'gif',
    // Class recordings and media, which is what the 200 MB ceiling is for
    'mp4', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'wav', 'zip'
  ]);

  const uploadSingleFile = async (file, targetFolder, customTitle = '', progressLabel = '') => {
    const payload = {
      title: customTitle || file.name.replace(/\.[^.]+$/, ''),
      description: uploadNote.trim(),
      category: uploadCategory,
      folder: targetFolder,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream',
      uploadedBy: currentUser.name,
      uploaderId: myId,
      branch: currentUser.branch || ''
    };

    // S3 is the only store. The file streams browser -> bucket; the database
    // row below carries just the metadata and the S3 key.
    let s3Result;
    try {
      s3Result = await uploadTrainingMaterialFile(file, {
        category: uploadCategory,
        folder: targetFolder,
        onProgress: ({ percent, transferred, total }) => {
          setUploadProgressText(
            `${progressLabel}${percent}% · ${formatSize(transferred)} of ${formatSize(total)} → AWS S3`
          );
        }
      });
    } catch (amplifyErr) {
      console.error('S3 upload failed:', amplifyErr);
      throw new Error(
        `"${file.name}" (${formatSize(file.size)}) could not be uploaded to the S3 bucket. ${
          amplifyErr?.message || 'Please check your connection and try again.'
        }`
      );
    }

    payload.storageKey = s3Result.storageKey;
    payload.storageUrl = s3Result.storageUrl;
    payload.storageProvider = 'amplify';

    setUploadProgressText(`${progressLabel}Saving to library…`);
    await uploadTrainingMaterial(payload);
    return 'amplify';
  };

  const handleFileUpload = async (e, isFolderUpload = false) => {
    if (!canManage) return;
    const rawFiles = Array.from(e.target.files || []);
    if (!rawFiles.length) return;

    // Every material lives in S3, so without a configured bucket there is
    // nowhere to put the file — say so instead of failing per file.
    if (!isAmplifyStorageConfigured()) {
      flash('AWS S3 storage is not configured in this build, so materials cannot be uploaded. Contact the administrator.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (folderInputRef.current) folderInputRef.current.value = '';
      return;
    }

    // Filter valid files (skip system hidden files like .DS_Store / Thumbs.db)
    const validFiles = [];
    const oversized = [];
    let skipped = 0;
    for (const f of rawFiles) {
      if (f.name.startsWith('.') || f.name.toLowerCase() === 'thumbs.db' || f.name.toLowerCase() === 'desktop.ini') {
        continue;
      }
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      if (isFolderUpload && !ALLOWED_EXTS.has(ext)) {
        skipped++;
        continue;
      }
      if (f.size > MAX_MB * 1024 * 1024) {
        oversized.push(`${f.name} (${formatSize(f.size)})`);
        skipped++;
        continue;
      }
      validFiles.push(f);
    }

    if (!validFiles.length) {
      flash(
        oversized.length
          ? `Too large for the ${MAX_MB} MB limit: ${oversized.slice(0, 3).join(', ')}`
          : `No valid files under ${MAX_MB} MB found to upload.`
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (folderInputRef.current) folderInputRef.current.value = '';
      return;
    }

    setUploading(true);
    let uploadedCount = 0;
    let detectedFolder = uploadFolder.trim();

    try {
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        const progressLabel = validFiles.length > 1 ? `File ${i + 1}/${validFiles.length} · ` : '';
        setUploadProgressText(`${progressLabel}Starting upload…`);
        let targetFolder = uploadFolder.trim();
        if (isFolderUpload && file.webkitRelativePath) {
          const pcFolder = file.webkitRelativePath.split('/')[0]?.trim();
          if (pcFolder) {
            targetFolder = targetFolder || pcFolder;
            detectedFolder = targetFolder;
          }
        }
        const customTitle = validFiles.length === 1 && !isFolderUpload ? uploadTitle.trim() : '';
        await uploadSingleFile(file, targetFolder, customTitle, progressLabel);
        uploadedCount++;
      }

      setUploadTitle('');
      setUploadNote('');
      await loadFolders();
      if (isFolderUpload && detectedFolder) {
        setActiveFolder(detectedFolder);
        setUploadFolder(detectedFolder);
      }
      const folderLabel = detectedFolder ? ` into folder "${detectedFolder}"` : '';
      const skipNote = skipped > 0 ? ` (${skipped} skipped: unsupported type or over ${MAX_MB} MB)` : '';
      flash(
        uploadedCount === 1
          ? `"${validFiles[0].name}" uploaded to AWS S3${folderLabel}${skipNote}`
          : `${uploadedCount} files uploaded to AWS S3${folderLabel}${skipNote}`
      );
      onChanged?.();
    } catch (err) {
      flash(
        err?.response?.data?.error ||
          err?.message ||
          `Upload failed after ${uploadedCount} file(s)`
      );
    }
    setUploading(false);
    setUploadProgressText('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  const handleTogglePin = async (m) => {
    if (!myId) return;
    try {
      await pinTrainingMaterial(m._id, myId, !(m.pinnedBy || []).includes(myId));
      onChanged?.();
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not update pin');
    }
  };

  const handleDelete = async (m) => {
    if (!canManage) return;
    if (!window.confirm(`Delete "${m.title}" from the LMS library?`)) return;
    try {
      await deleteTrainingMaterial(m._id);
      flash('Material deleted');
      onChanged?.();
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not delete');
    }
  };

  const openAssign = (m) => {
    if (!canManage) return;
    setAssignFor(m);
    setSelectedBatches(batches[0] ? [batches[0].name] : []);
    setAssignModule(batches[0]?.module || '');
    setAssignNote('');
  };

  const handleConfirmAssignment = async () => {
    if (!selectedBatches.length) {
      flash('Select at least one batch');
      return;
    }
    try {
      await assignTrainingMaterial(assignFor._id, {
        batches: selectedBatches,
        module: assignModule,
        note: assignNote,
        by: currentUser.name
      });
      flash(`Assigned "${assignFor.title}" to ${selectedBatches.join(', ')}`);
      setAssignFor(null);
      onChanged?.();
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not assign');
    }
  };

  const tabs = useMemo(() => {
    const base = ['All', 'PPT Decks', 'Pinned'];
    if (canManage) base.push('My uploads', 'Not allocated');
    return [...base, ...Array.from(new Set(materials.map((m) => m.category).filter(Boolean)))];
  }, [materials, canManage]);

  const myBatchNames = new Set(batches.map((b) => b.name));

  const isSearching = Boolean(searchQuery.trim());

  const filtered = materials.filter((m) => {
    const mFolder = String(m.folder || '').trim();
    if (activeFolder !== null) {
      if (mFolder !== activeFolder) return false;
    } else if (!isSearching && activeTab === 'All' && allFolders.length > 0) {
      // At Root with no search/filter, show only unfiled (root) materials below the folder cards
      if (mFolder !== '') return false;
    }
    if (activeTab === 'PPT Decks' && !isPptMaterial(m) && m.linkType !== 'canva') return false;
    if (activeTab === 'Pinned' && !(m.pinnedBy || []).includes(myId)) return false;
    if (activeTab === 'My uploads' && m.uploaderId !== myId) return false;
    if (activeTab === 'Not allocated' && allocationCount(m) > 0) return false;
    if (!['All', 'PPT Decks', 'Pinned', 'My uploads', 'Not allocated'].includes(activeTab) && m.category !== activeTab) return false;
    if (isSearching) {
      const q = searchQuery.toLowerCase();
      return [m.title, m.description, m.category, m.folder, m.uploadedBy, m.fileName, m.fileFormat, ...(m.allocatedTrainers || []).map((a) => a.name)].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const pptCount = materials.filter((m) => isPptMaterial(m) || m.linkType === 'canva').length;
  const stats = canManage
    ? [
        ['TOTAL MATERIALS', materials.length],
        ['PPT DECKS', pptCount],
        ['ALLOCATED', materials.filter((m) => allocationCount(m) > 0).length],
        ['NOT ALLOCATED', materials.filter((m) => allocationCount(m) === 0).length]
      ]
    : [
        ['ALLOCATED TO ME', materials.length],
        ['PPT DECKS', pptCount],
        ['ASSIGNED TO BATCHES', materials.filter((m) => (m.assignments || []).some((a) => myBatchNames.has(a.batch))).length],
        ['PINNED', materials.filter((m) => (m.pinnedBy || []).includes(myId)).length]
      ];

  return (
    <div className="space-y-6 pb-12 animate-fadeIn text-slate-800">
      {toast && (
        <div className="fixed top-6 right-6 z-50 bg-[#0f242d] text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 border border-teal-500/30 text-xs font-semibold animate-slideDown">
          <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Role-Aware LMS Header / Upload Panel */}
      {canManage ? (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-[#00897b]">
                <Presentation className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 tracking-tight">Upload LMS PPT &amp; Teaching Material</h2>
                <p className="text-[11px] text-slate-500">Head of Department &amp; Manager Upload Desk</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleMakeAllAnimated}
                title="Convert every PPT that has no animated copy yet"
                className="px-3 py-1 rounded-full bg-white border border-teal-300 text-[#00897b] text-xs font-semibold hover:bg-teal-50 cursor-pointer"
              >
                Make all PPTs animated
              </button>
              <span className="px-3 py-1 rounded-full bg-[#e6f7f5] text-[#00897b] text-xs font-semibold">
                Visible to trainers only after you allocate
              </span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 text-xs text-slate-600 leading-relaxed">
            Upload <strong>PPT / PPTX</strong> presentations, PDFs, class recordings, or course materials — <strong>up to {MAX_MB} MB per file</strong>. Every file is stored in the academy&apos;s AWS S3 bucket and streams straight there from your browser — nothing is kept in the database. New files are visible only to Trainer Head &amp; Manager. Use <strong>Allocate</strong> on a file (or on a folder) to choose which trainers can see it — Team Leads and Trainers only see files allocated to them, view-only (download and delete are restricted).
          </div>
          <div className="border border-dashed border-[#009688]/60 bg-[#f9fdfd] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex items-center gap-1.5">
                <select
                  value={uploadFolder}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setShowNewFolderInput(true);
                    } else {
                      setUploadFolder(e.target.value);
                    }
                  }}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 font-medium focus:outline-none focus:border-teal-500"
                >
                  <option value="">📁 Root (No Folder)</option>
                  {allFolders.map((f) => (
                    <option key={f.name} value={f.name}>
                      📁 {f.name}
                    </option>
                  ))}
                  <option value="__new__">+ Create New Folder…</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowNewFolderInput((v) => !v)}
                  title="Create new folder"
                  className="p-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-500 text-teal-700 shrink-0 cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                </button>
              </div>
              <select
                value={uploadCategory}
                onChange={(e) => setUploadCategory(e.target.value)}
                className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 font-medium focus:outline-none focus:border-teal-500"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Title (optional, defaults to file name)"
                className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs focus:outline-none focus:border-teal-500"
              />
              <input
                value={uploadNote}
                onChange={(e) => setUploadNote(e.target.value)}
                placeholder="Topic / module note (optional)"
                className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-xs focus:outline-none focus:border-teal-500"
              />
            </div>

            {showNewFolderInput && (
              <form onSubmit={handleCreateFolder} className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-teal-200">
                <Folder className="w-4 h-4 text-teal-600 shrink-0 ml-1" />
                <input
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Enter folder name (e.g. CCP, CPC, ICD-10)"
                  autoFocus
                  className="flex-1 text-xs px-2 py-1 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-[#00897b] hover:bg-[#007a6d] text-white text-xs font-bold cursor-pointer"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowNewFolderInput(false);
                    setNewFolderName('');
                  }}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            )}

            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => handleFileUpload(e, false)}
              multiple
              className="hidden"
              accept=".ppt,.pptx,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm,.mkv,.mp3,.m4a,.wav,.zip"
            />
            <input
              type="file"
              ref={folderInputRef}
              onChange={(e) => handleFileUpload(e, true)}
              webkitdirectory=""
              directory=""
              multiple
              className="hidden"
            />

            <div className="flex items-center flex-wrap gap-2.5">
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                type="button"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00897b] hover:bg-[#007a6d] disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>
                  {uploading
                    ? uploadProgressText || 'Uploading…'
                    : uploadFolder
                    ? `Choose Files & Upload to "${uploadFolder}"`
                    : 'Choose PPT / Files & Upload'}
                </span>
              </button>
              <button
                onClick={() => folderInputRef.current?.click()}
                disabled={uploading}
                type="button"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-teal-50 border border-teal-300 disabled:opacity-50 text-[#00897b] text-xs font-bold shadow-xs transition-all cursor-pointer"
              >
                <FolderUp className="w-4 h-4" />
                <span>Upload Folder from PC</span>
              </button>
              <button
                onClick={() => { setShowCanva((v) => !v); setCanvaError(''); }}
                disabled={uploading}
                type="button"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-violet-50 border border-violet-300 disabled:opacity-50 text-violet-700 text-xs font-bold shadow-xs transition-all cursor-pointer"
                title="Add a Canva presentation — animations play exactly as in Canva"
              >
                <Link2 className="w-4 h-4" />
                <span>Add Canva Link</span>
              </button>
              {uploadFolder && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                  <Folder className="w-3.5 h-3.5 text-teal-600" />
                  <span>Target: {uploadFolder}</span>
                </span>
              )}
            </div>

            {showCanva && (
              <form onSubmit={saveCanvaLink} className="bg-white rounded-xl border border-violet-200 p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-violet-800 flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5" /> Add a Canva presentation</div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  <b>To play inside the dashboard:</b> in Canva click <b>Share</b> → <b>See all</b> → <b>Public view link</b> → <b>Create</b> → <b>Copy</b>, and paste it here.
                  The dashboard gives it only to allocated trainers — students never get it, they see it when the trainer shares the screen in class.
                  (An …/edit link also works, but then trainers open it in Canva in a new tab.)
                </p>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_2fr_auto] gap-2">
                  <input value={canvaTitle} onChange={(e) => setCanvaTitle(e.target.value)} placeholder="Title (e.g. CPC – E/M Coding Module 3)"
                    className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:outline-none focus:border-violet-500" />
                  <input value={canvaUrl} onChange={(e) => setCanvaUrl(e.target.value)} placeholder="https://www.canva.com/design/…/view"
                    className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono focus:outline-none focus:border-violet-500" />
                  <button type="submit" disabled={canvaSaving}
                    className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer">
                    {canvaSaving ? 'Saving…' : 'Save'}
                  </button>
                </div>
                {canvaError && <div className="text-[11px] font-semibold text-rose-700 bg-rose-50 rounded-lg px-3 py-2">{canvaError}</div>}
              </form>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-gradient-to-r from-[#0f242d] to-[#133544] text-white rounded-2xl border border-teal-500/20 p-5 shadow-sm flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center text-teal-300 shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">LMS Presentation &amp; Study Library</h2>
              <p className="text-xs text-slate-300 mt-0.5">
PPT decks and course materials allocated to you by your Trainer Head &amp; Manager. Click <strong>Open &amp; View</strong> to present inside the dashboard.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-500/15 border border-teal-400/30 text-teal-200 text-[11px] font-bold">
            <Lock className="w-3.5 h-3.5" />
            <span>View-Only · Download &amp; Delete Disabled</span>
          </span>
        </div>
      )}

      {/* LMS Library Catalog */}
      <div className="space-y-5">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xl">📚</span>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">LMS Course Decks &amp; Materials</h2>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search PPTs or materials…"
              className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-teal-500 w-56 sm:w-64"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map(([label, value]) => (
            <div key={label} className="bg-white rounded-2xl border border-slate-200/80 p-5 text-center shadow-xs">
              <div className="text-3xl font-black text-slate-900">{value}</div>
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1.5">{label}</div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === tab
                  ? 'bg-[#0f242d] text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Folder Breadcrumb or Folders Grid */}
        {activeFolder !== null ? (
          <div className="flex items-center justify-between flex-wrap gap-2 bg-teal-50/70 border border-teal-200 rounded-2xl px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <button
                type="button"
                onClick={() => openFolder(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-teal-400 text-slate-700 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Folders</span>
              </button>
              <span className="text-slate-400">/</span>
              <span className="inline-flex items-center gap-1.5 text-teal-800">
                <Folder className="w-4 h-4 fill-teal-500/20 text-teal-600" />
                <span>{activeFolder}</span>
              </span>
              <span className="text-[11px] font-medium text-slate-500">({filtered.length} files)</span>
            </div>
          </div>
        ) : (
          !isSearching &&
          activeTab === 'All' &&
          (allFolders.length > 0 || canManage) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Folders</span>
                {canManage && !showNewFolderInput && (
                  <button
                    type="button"
                    onClick={() => setShowNewFolderInput(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 text-teal-700 text-xs font-semibold cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>New Folder</span>
                  </button>
                )}
              </div>
              {allFolders.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {allFolders.map((folder) => {
                    const count = materials.filter((m) => String(m.folder || '').trim() === folder.name).length;
                    const isRenaming = renamingFolder === folder.name;
                    return (
                      <div
                        key={folder.name}
                        className="group bg-white rounded-2xl border border-slate-200/90 hover:border-teal-400 hover:shadow-sm p-3.5 transition-all flex flex-col justify-between"
                      >
                        {isRenaming ? (
                          <div className="space-y-2">
                            <input
                              value={renameFolderValue}
                              onChange={(e) => setRenameFolderValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleRenameFolder(folder);
                                if (e.key === 'Escape') setRenamingFolder(null);
                              }}
                              autoFocus
                              className="w-full text-xs border border-teal-400 rounded-lg px-2 py-1 focus:outline-none"
                            />
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setRenamingFolder(null)}
                                className="px-2 py-0.5 text-[10px] text-slate-500 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRenameFolder(folder)}
                                className="px-2 py-0.5 text-[10px] bg-teal-600 text-white rounded font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openFolder(folder.name)}
                              className="flex items-start gap-2.5 text-left w-full cursor-pointer"
                            >
                              <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-600 shrink-0">
                                <Folder className="w-4 h-4 fill-amber-400/30" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900 truncate">{folder.name}</div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {count} {count === 1 ? 'file' : 'files'}
                                </div>
                              </div>
                            </button>
                            {canManage && (
                              <div className="flex items-center justify-end gap-1 mt-2 pt-1.5 border-t border-slate-100 opacity-70 group-hover:opacity-100">
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAllocate(
                                      materials.filter((m) => String(m.folder || '').trim() === folder.name),
                                      folder.name
                                    )
                                  }
                                  disabled={count === 0}
                                  title={count === 0 ? 'Folder is empty' : 'Allocate all files in this folder to trainers'}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-teal-700 disabled:opacity-30 cursor-pointer"
                                >
                                  <Users className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingFolder(folder.name);
                                    setRenameFolderValue(folder.name);
                                  }}
                                  title="Rename folder"
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-teal-700 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFolder(folder)}
                                  title="Delete folder"
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )
        )}

        {filtered.length === 0 ? (
          <div className="py-10 text-center rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">
            {materials.length === 0
              ? canManage
                ? 'No PPTs or materials uploaded yet. Upload one above to share across all trainer dashboards.'
                : 'No PPTs or materials have been allocated to you yet. Your Trainer Head or Manager will allocate files to you.'
              : activeFolder !== null
              ? `No materials in folder "${activeFolder}" yet. Use the upload box above to add files here.`
              : allFolders.length > 0 && activeTab === 'All' && !isSearching
              ? 'All materials are organized inside folders above. Click any folder to view its files.'
              : 'No materials match this filter.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {filtered.map((m) => {
              const pinned = (m.pinnedBy || []).includes(myId);
              const myAssignments = (m.assignments || []).filter((a) => myBatchNames.has(a.batch));
              const isPpt = isPptMaterial(m);
              return (
                <div
                  key={m._id}
                  className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#ede9fe] text-[#6d28d9] truncate">
                          {m.category}
                        </span>
                        {m.fileFormat && (
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${formatBadgeStyle(m)}`}>
                            {m.fileFormat}
                          </span>
                        )}
                        {canManage && isPpt && (() => {
                          const b = html5Badge(m);
                          return b.action ? (
                            <button type="button" onClick={() => handleMakeAnimated(m)} title={b.title || 'Make an animated HTML5 copy of this deck'}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${b.cls}`}>
                              {b.text}
                            </button>
                          ) : (
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${b.cls}`}>{b.text}</span>
                          );
                        })()}
                        {m.folder && activeFolder === null && (
                          <button
                            type="button"
                            onClick={() => openFolder(m.folder)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                          >
                            <Folder className="w-2.5 h-2.5" />
                            <span>{m.folder}</span>
                          </button>
                        )}
                      </div>
                      <button type="button" onClick={() => handleTogglePin(m)} title={pinned ? 'Unpin' : 'Pin'} className="cursor-pointer shrink-0">
                        <Star className={`w-4 h-4 ${pinned ? 'fill-[#00897b] text-[#00897b]' : 'text-slate-300 hover:text-[#00897b]'}`} />
                      </button>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 mt-2.5 leading-snug break-words">{m.title}</h3>
                    <p className="text-[11px] text-slate-500 font-medium mt-1">
                      {[m.uploadedBy, m.branch].filter(Boolean).join(' · ')} · {new Date(m.createdAt).toLocaleDateString('en-IN')}
                    </p>
                    {m.description && <p className="text-[11px] text-slate-600 mt-2 leading-relaxed">{m.description}</p>}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => openAllocate([m], m.title)}
                        title={(m.allocatedTrainers || []).map((a) => a.name).join(', ') || 'Not allocated to any trainer'}
                        className={`mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                          allocationCount(m) > 0
                            ? 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>
                          {allocationCount(m) === 0
                            ? 'Not allocated · Head & Manager only'
                            : allocationCount(m) <= 2
                            ? (m.allocatedTrainers || []).map((a) => a.name).join(', ')
                            : `${allocationCount(m)} trainers`}
                        </span>
                      </button>
                    )}
                    {myAssignments.length > 0 && (
                      <p className="text-[10px] text-teal-700 font-semibold mt-2">
                        Assigned: {myAssignments.map((a) => a.batch).join(', ')}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-3">
                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-medium">
                      <span>
                        {m.fileFormat || 'FILE'} · {m.linkType === 'canva' ? (/\?embed$/.test(m.linkUrl || '') ? 'Canva · plays in dashboard' : 'Canva · private, present in class') : formatSize(m.fileSize)}
                      </span>
                      {canManage ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMoveFor(m);
                              setMoveTargetFolder(m.folder || '');
                            }}
                            className="p-1 rounded hover:text-teal-700 cursor-pointer"
                            title="Move to folder"
                          >
                            <FolderInput className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(m)}
                            className="p-1 rounded hover:text-rose-600 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                          <Lock className="w-3 h-3" />
                          View only
                        </span>
                      )}
                    </div>

                    {canManage ? (
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => setViewer(m)}
                          className="py-2 px-3 rounded-xl bg-[#0f242d] hover:bg-[#1a3847] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isPpt ? 'View' : 'Open'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openAllocate([m], m.title)}
                          title="Allocate to trainers"
                          className="py-2 px-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Allocate</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openAssign(m)}
                          disabled={batches.length === 0}
                          title={batches.length === 0 ? 'No batches allocated' : 'Assign to batch'}
                          className="py-2 px-3 rounded-xl bg-[#fef3c7] hover:bg-[#fde68a] disabled:opacity-40 text-[#92400e] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Assign</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setViewer(m)}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#0f242d] hover:bg-[#1a3847] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 text-teal-400" />
                        <span>{isPpt ? 'Open & View PPT' : 'Open & View'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {viewer && (
        <LmsMaterialViewer
          material={viewer}
          canDownload={canManage}
          onClose={() => setViewer(null)}
        />
      )}

      {canManage && assignFor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Assign to Batch</h3>
              <button type="button" onClick={() => setAssignFor(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs">
              <div className="font-bold text-slate-900 truncate">{assignFor.title}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {assignFor.category} · {assignFor.fileFormat} · {formatSize(assignFor.fileSize)}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-2">Batches</label>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {batches.map((batch) => {
                  const checked = selectedBatches.includes(batch.name);
                  return (
                    <label
                      key={batch.id}
                      className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer text-xs ${
                        checked ? 'bg-teal-50/70 border-teal-300 text-teal-900 font-semibold' : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedBatches((prev) =>
                              prev.includes(batch.name) ? prev.filter((b) => b !== batch.name) : [...prev, batch.name]
                            )
                          }
                          className="w-4 h-4"
                        />
                        <span>
                          {batch.name}
                          {batch.timing ? ` (${batch.timing})` : ''}
                        </span>
                      </span>
                      <span className="text-[10px] text-slate-400 font-normal">{batch.students.length} students</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">Module / shelf</label>
              <input
                value={assignModule}
                onChange={(e) => setAssignModule(e.target.value)}
                placeholder="e.g. Module 3"
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-teal-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">Note for students (optional)</label>
              <textarea
                rows={2}
                value={assignNote}
                onChange={(e) => setAssignNote(e.target.value)}
                className="w-full p-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-teal-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAssignFor(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAssignment}
                className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#007a6d] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Assign</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {canManage && allocateFor && (() => {
        const q = allocSearch.trim().toLowerCase();
        const visible = trainerList.filter(
          (t) => !q || [t.name, t.trainerId, t.email, t.branch, t.role].some((v) => String(v || '').toLowerCase().includes(q))
        );
        const allVisibleTicked = visible.length > 0 && visible.every((t) => allocSelected.includes(trainerKey(t)));
        const toggle = (k) =>
          setAllocSelected((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-600" />
                  Allocate to Trainers
                </h3>
                <button type="button" onClick={() => setAllocateFor(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs">
                <div className="font-bold text-slate-900 truncate">
                  {allocateFor.materials.length > 1 ? `📁 ${allocateFor.label}` : allocateFor.label}
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5">
                  {allocateFor.materials.length > 1
                    ? `${allocateFor.materials.length} files — the selection below replaces the allocation of every file in this folder`
                    : 'Only the ticked trainers will see this file. Untick everyone to keep it Head & Manager only.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={allocSearch}
                    onChange={(e) => setAllocSearch(e.target.value)}
                    placeholder="Search trainer, branch…"
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-teal-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAllocSelected((prev) => {
                      const keys = visible.map(trainerKey);
                      return allVisibleTicked ? prev.filter((k) => !keys.includes(k)) : Array.from(new Set([...prev, ...keys]));
                    })
                  }
                  disabled={visible.length === 0}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-[11px] font-bold text-slate-600 hover:border-teal-400 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  {allVisibleTicked ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {trainerList.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">No trainers found.</div>
                ) : visible.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">No trainers match "{allocSearch}".</div>
                ) : (
                  visible.map((t) => {
                    const k = trainerKey(t);
                    const checked = allocSelected.includes(k);
                    return (
                      <label
                        key={k}
                        className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer text-xs ${
                          checked ? 'bg-teal-50/70 border-teal-300 text-teal-900 font-semibold' : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input type="checkbox" checked={checked} onChange={() => toggle(k)} className="w-4 h-4 shrink-0" />
                          <span className="truncate">{t.name}</span>
                        </span>
                        <span className="text-[10px] text-slate-400 font-normal truncate ml-2">
                          {[t.role, t.branch].filter(Boolean).join(' · ')}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-500 font-medium">{allocSelected.length} selected</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAllocateFor(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAllocation}
                    disabled={allocSaving}
                    className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#007a6d] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{allocSaving ? 'Saving…' : 'Save Allocation'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      {canManage && moveFor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">Move to Folder</h3>
              <button type="button" onClick={() => setMoveFor(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs font-semibold text-slate-700 truncate">{moveFor.title}</div>
            <div className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">Select Folder</label>
              <select
                value={allFolders.some((f) => f.name === moveTargetFolder) || moveTargetFolder === '' ? moveTargetFolder : '__custom__'}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') setMoveTargetFolder(e.target.value);
                }}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700 focus:outline-none focus:border-teal-500"
              >
                <option value="">📁 Root (No Folder)</option>
                {allFolders.map((f) => (
                  <option key={f.name} value={f.name}>
                    📁 {f.name}
                  </option>
                ))}
              </select>
              <input
                value={moveTargetFolder}
                onChange={(e) => setMoveTargetFolder(e.target.value)}
                placeholder="Or type a new folder name (e.g. CCP)"
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-teal-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setMoveFor(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMoveMaterial}
                className="px-4 py-2 rounded-xl bg-[#00897b] hover:bg-[#007a6d] text-white text-xs font-bold cursor-pointer"
              >
                Move
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
