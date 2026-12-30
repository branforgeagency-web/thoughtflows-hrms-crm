import React, { useEffect, useMemo, useRef, useState } from 'react';
import useFileToken from '../hooks/useFileToken';
import {
  Eye,
  Send,
  Star,
  FileText,
  UploadCloud,
  Video,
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
  FolderInput,
  ArrowLeft,
  GraduationCap,
  GripVertical,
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
  orderTrainingFolders,
  orderTrainingMaterials,
  createTrainingFolder,
  updateTrainingFolder,
  deleteTrainingFolder,
  allocateTrainingMaterial,
  getTrainerSettings,
  convertTrainingMaterialHtml5,
  convertAllTrainingMaterialsHtml5
} from '../services/api';
import { isAmplifyStorageConfigured, uploadTrainingMaterialFile } from '../services/amplifyStorage';
import LmsMaterialViewer from './LmsMaterialViewer';
import LmsAccess, { CourseTag, FolderCoursesModal } from './LmsAccess';
import { PDF_MAX_MB, VIDEO_ACCEPT, VIDEO_MAX_MB, extOf, fileProblem, isVideoFile, mimeOf } from '../utils/lmsUpload';
import { accessOf, byPath, isInOrUnder, isInside, joinPath, leafOf, optionLabel, parentOf, partsOf } from '../utils/folderPath';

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

const isVideo = (m) => isVideoFile(m?.fileName) || String(m?.mimeType || '').startsWith('video/');

const formatBadgeStyle = (m) => {
  const fmt = String(m?.fileFormat || '').toUpperCase();
  if (fmt === 'CANVA') return 'bg-violet-100 text-violet-800 border-violet-200';
  if (fmt === 'PPT' || fmt === 'PPTX') return 'bg-amber-100 text-amber-800 border-amber-200';
  if ((fmt === 'ZIP' || String(m?.fileName || '').toLowerCase().endsWith('.zip')) && (m?.html5Status === 'ready')) return 'bg-teal-100 text-teal-800 border-teal-200';
  if (fmt === 'PDF') return 'bg-rose-100 text-rose-700 border-rose-200';
  if (isVideo(m)) return 'bg-indigo-100 text-indigo-800 border-indigo-200';
  if (['PNG', 'JPG', 'JPEG', 'WEBP'].includes(fmt)) return 'bg-sky-100 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

const trainerKey = (t = {}) => String(t.trainerId || t.name || '').trim();
const normPerson = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
// Places set by dragging come first; the rest keep the order they had
const byOrder = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9);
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
  materials: savedMaterials = [],
  trainers: trainersProp,
  canManage: canManageProp,
  onChanged
}) {
  useFileToken();
  const canManage = typeof canManageProp === 'boolean' ? canManageProp : inferCanManage(currentUser);

  // Just reordered: shown at once, until the reloaded list arrives
  const [newOrder, setNewOrder] = useState({}); // material id → place
  useEffect(() => { setNewOrder({}); }, [savedMaterials]);
  const materials = useMemo(
    () => savedMaterials.map((m) => (newOrder[m._id] ? { ...m, order: newOrder[m._id] } : m)),
    [savedMaterials, newOrder]
  );

  const [activeTab, setActiveTab] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadCategory, setUploadCategory] = useState('General');
  const [uploadFolder, setUploadFolder] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadNote, setUploadNote] = useState('');
  const [uploading, setUploading] = useState(false);
  // Canva presentation link (animations play inside Canva, no PPT conversion)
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
      setCanvaTitle(''); setCanvaUrl('');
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
  const cancelUpload = useRef(null);
  const [addKind, setAddKind] = useState('canva'); // canva | pdf | video
  const [uploadPercent, setUploadPercent] = useState(0);
  const [uploadError, setUploadError] = useState('');

  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState(null); // full path of the open folder; null = Root
  // New-folder form: '' closed · 'upload' in the add box (goes in the chosen folder) · 'here' in the open folder
  const [newFolderAt, setNewFolderAt] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolder, setRenamingFolder] = useState(null);
  const [renameFolderValue, setRenameFolderValue] = useState('');
  const [coursesFor, setCoursesFor] = useState(null); // folder whose courses are being chosen
  const [moveFor, setMoveFor] = useState(null);
  const [moveTargetFolder, setMoveTargetFolder] = useState('');
  const [moveNewFolder, setMoveNewFolder] = useState(''); // optional: a new folder inside the chosen one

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

  const toastTimer = useRef(null);
  const flash = (msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current); // an earlier message must not close this one
    toastTimer.current = setTimeout(() => setToast(null), 3500);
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
        if (byKey.has(key)) return;
        // Same person saved twice (roster record + login record, different ids):
        // same email, or same name in the same branch -> show once.
        // Same name in a different branch stays separate (two different people).
        const nm = normPerson(entry.name);
        const br = normPerson(entry.branch);
        const em = entry.email.toLowerCase();
        const twin = Array.from(byKey.values()).find((e) =>
          (em && e.email && e.email.toLowerCase() === em)
          || (nm && normPerson(e.name) === nm && (!br || !normPerson(e.branch) || normPerson(e.branch) === br)));
        if (twin) {
          twin.aliases = Array.from(new Set([...(twin.aliases || []), key]));
          if (!twin.email && entry.email) twin.email = entry.email;
          if (!twin.role && entry.role) twin.role = entry.role;
          if (!twin.branch && entry.branch) twin.branch = entry.branch;
          return;
        }
        byKey.set(key, entry);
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
    const canonical = new Map();
    trainerList.forEach((t) => (t.aliases || []).forEach((al) => canonical.set(al, trainerKey(t))));
    targetMaterials.forEach((m) =>
      (m.allocatedTrainers || []).forEach((a) => {
        const k = canonical.get(trainerKey(a)) || trainerKey(a);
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
          (a) => allocSelected.includes(trainerKey(a)) && !trainerList.some((t) => trainerKey(t) === trainerKey(a) || (t.aliases || []).includes(trainerKey(a)))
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
          : `${n === 1 ? `"${allocateFor.label}"` : `${n} files`} is no longer allocated to single trainers`
      );
      setAllocateFor(null);
      onChanged?.();
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not save allocation');
    }
    setAllocSaving(false);
  };

  // Saved folders, plus any folder (and the folders above it) that a material is in
  const allFolders = useMemo(() => {
    const byName = new Map();
    folders.forEach((f) => { if (f?.name) byName.set(f.name, f); });
    [...folders.map((f) => f?.name), ...materials.map((m) => String(m.folder || '').trim())].forEach((path) => {
      for (let p = path; p; p = parentOf(p)) if (!byName.has(p)) byName.set(p, { _id: null, name: p });
    });
    return Array.from(byName.values()).sort((a, b) => byPath(a.name, b.name));
  }, [folders, materials]);
  const folderOf = (m) => String(m.folder || '').trim();
  const folderMap = useMemo(() => new Map(folders.map((f) => [f.name, f])), [folders]);
  const courseAccess = (path) => accessOf(path, folderMap);
  const reachesTrainers = (m) => allocationCount(m) > 0 || courseAccess(folderOf(m)).courses.length > 0;
  const filesUnder = (path) => materials.filter((m) => isInOrUnder(folderOf(m), path)); // with its sub-folders
  const shownFolders = allFolders.filter((f) => parentOf(f.name) === (activeFolder || '')).sort(byOrder);

  const openFolder = (folderName) => {
    setActiveFolder(folderName);
    setUploadFolder(folderName || '');
    setActiveTab('All');
    setRenamingFolder(null);
    setNewFolderAt('');
  };

  const handleCreateFolder = async (e) => {
    e?.preventDefault?.();
    const name = newFolderName.trim();
    if (!name) return;
    const parent = newFolderAt === 'here' ? activeFolder || '' : uploadFolder;
    try {
      const made = await createTrainingFolder({ name, parent });
      setNewFolderName('');
      if (newFolderAt === 'upload') setUploadFolder(made.name);
      setNewFolderAt('');
      await loadFolders();
      flash(`Folder "${leafOf(made.name)}" created${parent ? ` in "${leafOf(parent)}"` : ''}`);
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not create folder');
    }
  };

  // After a rename or move: the open folder and the chosen folder follow
  const followFolder = (from, to) => {
    const follow = (p) => (p && isInOrUnder(p, from) ? to + p.slice(from.length) : p);
    setActiveFolder((p) => follow(p));
    setUploadFolder((p) => follow(p));
  };
  // A folder known only from its materials has no record yet
  const folderId = async (folder) => folder._id || (await createTrainingFolder({ name: leafOf(folder.name), parent: parentOf(folder.name) }))._id;

  const handleRenameFolder = async (folder) => {
    const next = renameFolderValue.trim();
    if (!next || next === leafOf(folder.name)) {
      setRenamingFolder(null);
      return;
    }
    try {
      const saved = await updateTrainingFolder(await folderId(folder), { name: next });
      followFolder(folder.name, saved.name);
      setRenamingFolder(null);
      await loadFolders();
      onChanged?.();
      flash(`Renamed folder to "${leafOf(saved.name)}"`);
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not rename folder');
    }
  };

  const handleDeleteFolder = async (folder) => {
    const count = filesUnder(folder.name).length;
    const subs = allFolders.filter((f) => isInside(f.name, folder.name)).length;
    const up = parentOf(folder.name);
    const name = leafOf(folder.name);
    const msg = count || subs
      ? `Delete folder "${name}"${subs ? ` and the ${subs} folder(s) inside it` : ''}?${count ? ` The ${count} file(s) inside are not deleted. They move to ${up ? `"${leafOf(up)}"` : 'Root'}.` : ''}`
      : `Delete empty folder "${name}"?`;
    if (!window.confirm(msg)) return;
    try {
      await deleteTrainingFolder(await folderId(folder));
      if (activeFolder && isInOrUnder(activeFolder, folder.name)) setActiveFolder(up || null);
      if (isInOrUnder(uploadFolder, folder.name)) setUploadFolder(up);
      await loadFolders();
      onChanged?.();
      flash(`Folder "${name}" deleted`);
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not delete folder');
    }
  };

  // moveFor: a material, or { isFolder: true, name, _id }
  const openMove = (what, from) => { setMoveFor(what); setMoveTargetFolder(from); setMoveNewFolder(''); };
  const handleMove = async () => {
    if (!moveFor) return;
    const to = joinPath(moveTargetFolder, moveNewFolder);
    try {
      if (moveFor.isFolder) {
        const saved = await updateTrainingFolder(await folderId(moveFor), { parent: to });
        followFolder(moveFor.name, saved.name);
      } else await moveTrainingMaterialFolder(moveFor._id, to);
      setMoveFor(null);
      await loadFolders();
      onChanged?.();
      flash(to ? `Moved to "${to}"` : 'Moved to Root');
    } catch (err) {
      flash(err?.response?.data?.error || 'Could not move it');
    }
  };

  // The file goes straight from the browser to S3; the database gets only its details.
  const uploadOne = async (file, title, label) => {
    const mimeType = mimeOf(file);
    const stored = await uploadTrainingMaterialFile(file, {
      category: uploadCategory,
      folder: uploadFolder,
      contentType: mimeType,
      onStart: (cancel) => { cancelUpload.current = cancel; },
      onProgress: ({ percent, transferred, total }) => {
        setUploadPercent(percent);
        setUploadProgressText(`${label}${percent}% · ${formatSize(transferred)} of ${formatSize(total)}`);
      }
    });
    cancelUpload.current = null;
    setUploadProgressText(`${label}Saving to library…`);
    await uploadTrainingMaterial({
      title: title || file.name.replace(/\.[^.]+$/, ''),
      description: uploadNote.trim(),
      category: uploadCategory,
      folder: uploadFolder,
      fileName: file.name,
      fileSize: file.size,
      mimeType,
      uploadedBy: currentUser.name,
      uploaderId: myId,
      branch: currentUser.branch || '',
      storageKey: stored.storageKey,
      storageUrl: stored.storageUrl,
      storageProvider: 'amplify'
    });
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!canManage || uploading || !files.length) return;
    setUploadError('');
    if (!isAmplifyStorageConfigured()) {
      setUploadError('File storage (AWS S3) is not set up in this build, so files can\'t be uploaded. Contact the administrator.');
      return;
    }
    setUploading(true);
    setUploadPercent(0);
    const problems = [];
    let done = 0;
    let stopped = false;
    for (let i = 0; i < files.length && !stopped; i += 1) {
      const file = files[i];
      const label = files.length > 1 ? `File ${i + 1} of ${files.length} · ` : '';
      setUploadPercent(0);
      setUploadProgressText(`${label}Checking ${file.name}…`);
      try {
        const problem = await fileProblem(file, addKind);
        if (problem) { problems.push(problem); continue; }
        await uploadOne(file, files.length === 1 ? uploadTitle.trim() : '', label);
        done += 1;
      } catch (err) {
        if (err?.name === 'CanceledError') { stopped = true; break; }
        console.error('LMS upload failed:', err);
        problems.push(`"${file.name}" could not be uploaded: ${err?.response?.data?.error || err?.message || 'check your internet and try again'}`);
      }
    }
    cancelUpload.current = null;
    setUploading(false);
    setUploadProgressText('');
    setUploadError(problems.join('\n'));
    if (done) {
      setUploadTitle('');
      setUploadNote('');
      await loadFolders();
      onChanged?.();
    }
    if (stopped) flash(done ? `Upload stopped. ${done} file(s) were already saved.` : 'Upload stopped');
    else if (done) flash(`${done === 1 && files.length === 1 ? `"${files[0].name}"` : `${done} files`} uploaded${uploadFolder ? ` to "${leafOf(uploadFolder)}"` : ''}. Allocate ${done === 1 ? 'it' : 'them'} to trainers next.`);
  };
  // Closing the tab would stop the upload
  useEffect(() => {
    if (!uploading) return undefined;
    const warn = (ev) => { ev.preventDefault(); ev.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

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
    const base = ['All', 'PPT Decks', 'PDFs', 'Videos', 'Pinned'];
    if (canManage) base.push('My uploads', 'Not allocated');
    return [...base, ...Array.from(new Set(materials.map((m) => m.category).filter(Boolean)))];
  }, [materials, canManage]);

  const myBatchNames = new Set(batches.map((b) => b.name));

  const isSearching = Boolean(searchQuery.trim());

  const filtered = materials.filter((m) => {
    const mFolder = folderOf(m);
    // Browsing: only what lies directly in the open folder. A search or a filter also looks in the folders inside it.
    const browsing = !isSearching && activeTab === 'All';
    if (browsing ? mFolder !== (activeFolder || '') : activeFolder !== null && !isInOrUnder(mFolder, activeFolder)) return false;
    if (activeTab === 'PPT Decks' && !isPptMaterial(m) && m.linkType !== 'canva') return false;
    if (activeTab === 'PDFs' && extOf(m.fileName) !== 'pdf') return false;
    if (activeTab === 'Videos' && !isVideo(m)) return false;
    if (activeTab === 'Pinned' && !(m.pinnedBy || []).includes(myId)) return false;
    if (activeTab === 'My uploads' && m.uploaderId !== myId) return false;
    if (activeTab === 'Not allocated' && reachesTrainers(m)) return false;
    if (!['All', 'PPT Decks', 'PDFs', 'Videos', 'Pinned', 'My uploads', 'Not allocated'].includes(activeTab) && m.category !== activeTab) return false;
    if (isSearching) {
      const q = searchQuery.toLowerCase();
      return [m.title, m.description, m.category, m.folder, m.uploadedBy, m.fileName, m.fileFormat, ...(m.allocatedTrainers || []).map((a) => a.name)].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Inside a folder: in the order set by dragging
  const inFolderView = !isSearching && activeTab === 'All';
  if (inFolderView) filtered.sort(byOrder);

  // ── Drag to change the order (Head / Manager). The cards make room while dragging; what is
  //    seen on dropping is saved. Dropping outside, or Esc, leaves everything as it was. ──
  const [drag, setDrag] = useState(null); // { kind: 'folders' | 'files', key, keys: the order shown now }
  const saving = useRef(Promise.resolve()); // one save after the other, so the last order wins
  const inDragOrder = (list, kind, keyOf) => {
    if (drag?.kind !== kind) return list;
    const at = new Map(drag.keys.map((k, i) => [k, i]));
    return [...list].sort((a, b) => (at.get(keyOf(a)) ?? 1e9) - (at.get(keyOf(b)) ?? 1e9));
  };
  const saveOrder = ({ kind, keys }) => {
    const folder = activeFolder || '';
    if (kind === 'files') setNewOrder((p) => ({ ...p, ...Object.fromEntries(keys.map((id, i) => [id, i + 1])) }));
    else {
      setFolders((list) => {
        const have = new Set(list.map((f) => f.name));
        return [...list.map((f) => (keys.includes(f.name) ? { ...f, order: keys.indexOf(f.name) + 1 } : f)),
          ...keys.filter((k) => !have.has(k)).map((name) => ({ _id: null, name, order: keys.indexOf(name) + 1 }))];
      });
    }
    saving.current = saving.current.then(async () => {
      try {
        if (kind === 'files') await orderTrainingMaterials(folder, keys);
        else await orderTrainingFolders(folder, keys);
        flash('New order saved');
      } catch (err) {
        if (kind === 'files') setNewOrder({});
        flash(err?.response?.data?.error || 'Could not save the new order. Check your internet and try again.');
      }
      await loadFolders();
      onChanged?.();
    });
  };
  // For one card. keys: the cards of its list as shown now
  const orderProps = (kind, key, keys) => (canManage && keys.length > 1 ? {
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
      setTimeout(() => setDrag({ kind, key, keys }), 0); // changing the page in this same moment cancels the drag in Chrome
    },
    onDragEnd: () => setDrag(null),
    onDragEnter: () => {
      if (drag?.kind !== kind || drag.key === key) return;
      const to = drag.keys.indexOf(key);
      const next = drag.keys.filter((k) => k !== drag.key);
      next.splice(to, 0, drag.key); // takes the place of the card it is over
      setDrag({ ...drag, keys: next, moved: true });
    }
  } : {});
  const orderGrid = (kind) => ({
    onDragOver: (e) => { if (drag?.kind === kind) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } },
    onDrop: (e) => {
      if (drag?.kind !== kind) return;
      e.preventDefault();
      if (drag.moved) saveOrder(drag);
      setDrag(null);
    }
  });
  const folderCards = inDragOrder(shownFolders, 'folders', (f) => f.name);
  const fileCards = inDragOrder(filtered, 'files', (m) => String(m._id));
  const folderKeys = folderCards.map((f) => f.name);
  const fileKeys = inFolderView ? fileCards.map((m) => String(m._id)) : [];
  const isDragged = (kind, key) => drag?.kind === kind && drag.key === key;
  const DRAGGED = 'opacity-50 ring-2 ring-teal-500';
  const grip = <GripVertical aria-hidden="true" className="w-4 h-4 shrink-0 text-slate-400 cursor-grab" />;

  const pptCount = materials.filter((m) => isPptMaterial(m) || m.linkType === 'canva').length;
  const stats = canManage
    ? [
        ['TOTAL MATERIALS', materials.length],
        ['PPT DECKS', pptCount],
        ['ALLOCATED', materials.filter(reachesTrainers).length],
        ['NOT ALLOCATED', materials.filter((m) => !reachesTrainers(m)).length]
      ]
    : [
        ['MY FILES', materials.length],
        ['PPT DECKS', pptCount],
        ['ASSIGNED TO BATCHES', materials.filter((m) => (m.assignments || []).some((a) => myBatchNames.has(a.batch))).length],
        ['PINNED', materials.filter((m) => (m.pinnedBy || []).includes(myId)).length]
      ];

  const newFolderForm = (parent) => (
    <form onSubmit={handleCreateFolder} className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-teal-200">
      <Folder className="w-4 h-4 text-teal-600 shrink-0 ml-1" />
      <input
        value={newFolderName}
        onChange={(e) => setNewFolderName(e.target.value)}
        placeholder={parent ? `New folder inside "${leafOf(parent)}"` : 'Enter folder name (e.g. CCP, CPC, ICD-10)'}
        aria-label="Folder name"
        maxLength={120}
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
          setNewFolderAt('');
          setNewFolderName('');
        }}
        className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </form>
  );
  // 📁 Root / CPC / Surgery — each part opens that folder
  const crumbs = partsOf(activeFolder).map((name, i, all) => ({ name, path: joinPath(...all.slice(0, i + 1)) }));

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
                <h2 className="text-base font-bold text-slate-900 tracking-tight">Add Teaching Material</h2>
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
                Link folders to courses to show files automatically
              </span>
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200 text-xs text-slate-600 leading-relaxed">
            Add a <strong>Canva presentation</strong>, a <strong>study material PDF</strong> or a <strong>video</strong>. Choose the folder and category, then add it. Files in a folder <strong>linked to a course</strong> show by themselves to the trainers who have that course&apos;s syllabus, and to its students if you allow it. For anything else, <strong>Allocate</strong> a file to single trainers or <strong>Assign</strong> it to a batch. Everything is view only, no download. Students never get Canva links; they see those when the trainer shares the screen in class.
          </div>
          <div className="border border-dashed border-[#009688]/60 bg-[#f9fdfd] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex items-center gap-1.5">
                <select
                  value={uploadFolder}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setNewFolderAt('upload');
                    } else {
                      setUploadFolder(e.target.value);
                    }
                  }}
                  className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-700 font-medium focus:outline-none focus:border-teal-500"
                >
                  <option value="">📁 Root (No Folder)</option>
                  {allFolders.map((f) => (
                    <option key={f.name} value={f.name}>
                      {optionLabel(f.name)}
                    </option>
                  ))}
                  <option value="__new__">+ Create New Folder…</option>
                </select>
                <button
                  type="button"
                  onClick={() => setNewFolderAt((v) => (v === 'upload' ? '' : 'upload'))}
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

            {newFolderAt === 'upload' && newFolderForm(uploadFolder)}

            <div className="flex items-center flex-wrap gap-2.5">
              {uploadFolder && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-semibold">
                  <Folder className="w-3.5 h-3.5 text-teal-600" />
                  <span className="min-w-0 break-words">Target: {uploadFolder}</span>
                </span>
              )}
            </div>

            <div role="tablist" aria-label="What to add" className="flex flex-wrap gap-2">
              {[['canva', 'Canva presentation', Link2], ['pdf', 'Study material (PDF)', FileText], ['video', 'Video', Video]].map(([k, l, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={addKind === k} disabled={uploading} onClick={() => { setAddKind(k); setUploadError(''); }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer disabled:cursor-not-allowed ${addKind === k ? 'bg-[#0f242d] text-white border-[#0f242d]' : 'bg-white text-slate-600 border-slate-200 hover:border-teal-400 disabled:opacity-50'}`}>
                  <Icon className="w-3.5 h-3.5" />{l}
                </button>
              ))}
            </div>

            {addKind !== 'canva' && (
              <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <input ref={fileInputRef} type="file" multiple hidden aria-label={addKind === 'pdf' ? 'PDF files' : 'Video files'} accept={addKind === 'pdf' ? '.pdf,application/pdf' : VIDEO_ACCEPT} onChange={handleFileUpload} />
                {uploading ? (
                  <div className="space-y-2" role="status">
                    <div className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-700">
                      <span className="min-w-0 break-words">{uploadProgressText}</span>
                      <button type="button" onClick={() => cancelUpload.current?.()} className="shrink-0 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-rose-300 text-rose-700 font-bold cursor-pointer">Stop</button>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-teal-600 transition-all" style={{ width: `${uploadPercent}%` }} /></div>
                    <p className="text-[11px] text-slate-500">Keep this page open until the upload finishes.</p>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#00897b] hover:bg-[#007a6d] text-white text-xs font-bold cursor-pointer">
                      <UploadCloud className="w-4 h-4" />{addKind === 'pdf' ? 'Choose PDF files' : 'Choose videos'}
                    </button>
                    <span className="text-[11px] text-slate-500">{addKind === 'pdf' ? `One or more PDFs, up to ${PDF_MAX_MB} MB each.` : `MP4, MOV or WebM, up to ${VIDEO_MAX_MB / 1024} GB each. MP4 plays on every phone.`} The title box above is used when you choose one file.</span>
                  </div>
                )}
                {uploadError && <div role="alert" className="whitespace-pre-line text-[11px] font-semibold text-rose-700 bg-rose-50 rounded-lg px-3 py-2">{uploadError}</div>}
              </div>
            )}
            {addKind === 'canva' && (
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
Files of your courses, and files your Trainer Head &amp; Manager gave you. Click <strong>Open &amp; View</strong> to present inside the dashboard.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-500/15 border border-teal-400/30 text-teal-200 text-[11px] font-bold">
            <Lock className="w-3.5 h-3.5" />
            <span>View-Only · Download &amp; Delete Disabled</span>
          </span>
        </div>
      )}

      <LmsAccess canManage={canManage} materials={materials} onChanged={onChanged} />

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
        {activeFolder !== null && (
          <nav aria-label="Folder path" className="flex items-center flex-wrap gap-2 bg-teal-50/70 border border-teal-200 rounded-2xl px-4 py-3 text-xs font-bold text-slate-800">
            <button
              type="button"
              onClick={() => openFolder(parentOf(activeFolder) || null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-teal-400 text-slate-700 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <button type="button" onClick={() => openFolder(null)} className="px-1 text-slate-600 hover:text-teal-700 hover:underline cursor-pointer">All Folders</button>
            {crumbs.map((c, i) => (
              <React.Fragment key={c.path}>
                <span className="text-slate-400">/</span>
                {i < crumbs.length - 1
                  ? <button type="button" onClick={() => openFolder(c.path)} className="px-1 text-slate-600 hover:text-teal-700 hover:underline break-words text-left cursor-pointer">{c.name}</button>
                  : (
                    <span aria-current="page" className="inline-flex items-center gap-1.5 text-teal-800 min-w-0">
                      <Folder className="w-4 h-4 fill-teal-500/20 text-teal-600 shrink-0" />
                      <span className="min-w-0 break-words">{c.name}</span>
                    </span>
                  )}
              </React.Fragment>
            ))}
            <span className="text-[11px] font-medium text-slate-500">({filtered.length} files)</span>
            {canManage && <CourseTag access={courseAccess(activeFolder)} onClick={() => setCoursesFor(activeFolder)} />}
          </nav>
        )}
        {!isSearching && activeTab === 'All' && (shownFolders.length > 0 || canManage) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{activeFolder ? 'Folders inside' : 'Folders'}
                  {canManage && (folderKeys.length > 1 || fileKeys.length > 1) && <span className="ml-2 normal-case tracking-normal font-medium">Drag a folder or file to change its place</span>}
                </span>
                {canManage && newFolderAt !== 'here' && (
                  <button
                    type="button"
                    onClick={() => { setNewFolderName(''); setNewFolderAt('here'); }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-teal-400 text-teal-700 text-xs font-semibold cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>{activeFolder ? 'New Folder Here' : 'New Folder'}</span>
                  </button>
                )}
              </div>
              {canManage && newFolderAt === 'here' && newFolderForm(activeFolder)}
              {shownFolders.length > 0 && (
                <div {...orderGrid('folders')} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {folderCards.map((folder) => {
                    const count = filesUnder(folder.name).length;
                    const subs = allFolders.filter((f) => parentOf(f.name) === folder.name).length;
                    const isRenaming = renamingFolder === folder.name;
                    return (
                      <div
                        key={folder.name}
                        {...(renamingFolder ? {} : orderProps('folders', folder.name, folderKeys))}
                        className={`group bg-white rounded-2xl border border-slate-200/90 hover:border-teal-400 hover:shadow-sm p-3.5 flex flex-col justify-between ${isDragged('folders', folder.name) ? DRAGGED : ''}`}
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
                                <div className="text-xs font-bold text-slate-900 break-words">{leafOf(folder.name)}</div>
                                <div className="text-[11px] text-slate-400 mt-0.5">
                                  {subs > 0 && `${subs} ${subs === 1 ? 'folder' : 'folders'} · `}{count} {count === 1 ? 'file' : 'files'}
                                </div>
                              </div>
                            </button>
                            {canManage && <div className="mt-2"><CourseTag access={courseAccess(folder.name)} onClick={() => setCoursesFor(folder.name)} /></div>}
                            {canManage && (
                              <div className="flex items-center justify-end gap-1 mt-2 pt-1.5 border-t border-slate-100 opacity-70 group-hover:opacity-100">
                                {folderKeys.length > 1 && <span title="Drag to change the order" className="mr-auto">{grip}</span>}
                                <button
                                  type="button"
                                  onClick={() =>
                                    openAllocate(
                                      filesUnder(folder.name),
                                      leafOf(folder.name)
                                    )
                                  }
                                  disabled={count === 0}
                                  title={count === 0 ? 'Folder is empty' : subs ? 'Allocate all files in this folder and its sub-folders to trainers' : 'Allocate all files in this folder to trainers'}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-teal-700 disabled:opacity-30 cursor-pointer"
                                >
                                  <Users className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCoursesFor(folder.name)}
                                  title="Courses of this folder"
                                  aria-label={`Courses of folder ${leafOf(folder.name)}`}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-teal-700 cursor-pointer"
                                >
                                  <GraduationCap className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingFolder(folder.name);
                                    setRenameFolderValue(leafOf(folder.name));
                                  }}
                                  title="Rename folder"
                                  aria-label={`Rename folder ${leafOf(folder.name)}`}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-teal-700 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openMove({ ...folder, isFolder: true }, parentOf(folder.name))}
                                  title="Move into another folder"
                                  aria-label={`Move folder ${leafOf(folder.name)}`}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-teal-700 cursor-pointer"
                                >
                                  <FolderInput className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteFolder(folder)}
                                  title="Delete folder"
                                  aria-label={`Delete folder ${leafOf(folder.name)}`}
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
        )}

        {filtered.length === 0 ? (
          <div className="py-10 text-center rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">
            {materials.length === 0
              ? canManage
                ? 'No PPTs or materials uploaded yet. Upload one above to share across all trainer dashboards.'
                : 'There are no files for your courses yet. Use “Request a file” above if you need one.'
              : activeFolder !== null
              ? shownFolders.length > 0 && activeTab === 'All' && !isSearching
                ? `No files directly in "${leafOf(activeFolder)}". Open a folder above to see its files.`
                : isSearching || activeTab !== 'All'
                  ? `Nothing in "${leafOf(activeFolder)}" matches.`
                  : `No materials in folder "${leafOf(activeFolder)}" yet.${canManage ? ' Use the box above to add files here.' : ''}`
              : allFolders.length > 0 && activeTab === 'All' && !isSearching
              ? 'All materials are organized inside folders above. Click any folder to view its files.'
              : 'No materials match this filter.'}
          </div>
        ) : (
          <div {...orderGrid('files')} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {fileCards.map((m) => {
              const pinned = (m.pinnedBy || []).includes(myId);
              const myAssignments = (m.assignments || []).filter((a) => myBatchNames.has(a.batch));
              const isPpt = isPptMaterial(m);
              return (
                <div
                  key={m._id}
                  {...orderProps('files', String(m._id), fileKeys)}
                  className={`bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-xs hover:shadow-md flex flex-col justify-between ${isDragged('files', String(m._id)) ? DRAGGED : ''}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                        {canManage && fileKeys.length > 1 && <span title="Drag to change the order">{grip}</span>}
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
                        {m.folder && folderOf(m) !== activeFolder && (
                          <button
                            type="button"
                            onClick={() => openFolder(m.folder)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                          >
                            <Folder className="w-2.5 h-2.5" />
                            <span className="text-left break-words">{m.folder}</span>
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
                          reachesTrainers(m)
                            ? 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        }`}
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>
                          {allocationCount(m) === 0
                            ? (reachesTrainers(m) ? 'Add single trainers' : 'Not allocated · Head & Manager only')
                            : allocationCount(m) <= 2
                            ? (m.allocatedTrainers || []).map((a) => a.name).join(', ')
                            : `${allocationCount(m)} trainers`}
                        </span>
                      </button>
                    )}
                    {canManage && courseAccess(folderOf(m)).courses.length > 0 && <div className="mt-2"><CourseTag access={courseAccess(folderOf(m))} /></div>}
                    {!canManage && 'viaCourse' in m && <p className="text-[11px] text-slate-600 mt-2">{m.viaCourse ? 'From your course' : 'Allocated to you'}</p>}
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
                            onClick={() => openMove(m, folderOf(m))}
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
                          <span>{isPpt ? 'View' : isVideo(m) ? 'Watch' : 'Open'}</span>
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
                        <span>{isPpt ? 'Open & View PPT' : isVideo(m) ? 'Watch video' : 'Open & View'}</span>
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
                    ? `${allocateFor.materials.length} files — the selection below replaces the allocation of every file in this folder and the folders inside it`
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
      {canManage && coursesFor && (
        <FolderCoursesModal key={coursesFor} folder={coursesFor} folders={folderMap} onClose={() => setCoursesFor(null)}
          onSaved={async (msg) => { setCoursesFor(null); flash(msg); await loadFolders(); onChanged?.(); }} />
      )}
      {canManage && moveFor && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">{moveFor.isFolder ? 'Move Folder' : 'Move to Folder'}</h3>
              <button type="button" onClick={() => setMoveFor(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs font-semibold text-slate-700 break-words">{moveFor.isFolder ? `📁 ${leafOf(moveFor.name)} (with everything inside it)` : moveFor.title}</div>
            <div className="space-y-2">
              <label htmlFor="tf-move-to" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">Move into</label>
              <select
                id="tf-move-to"
                value={moveTargetFolder}
                onChange={(e) => setMoveTargetFolder(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700 focus:outline-none focus:border-teal-500"
              >
                <option value="">📁 Root (No Folder)</option>
                {allFolders.filter((f) => !moveFor.isFolder || !isInOrUnder(f.name, moveFor.name)).map((f) => (
                  <option key={f.name} value={f.name}>
                    {optionLabel(f.name)}
                  </option>
                ))}
              </select>
              <input
                value={moveNewFolder}
                onChange={(e) => setMoveNewFolder(e.target.value)}
                maxLength={120}
                placeholder={`Or a new folder inside ${moveTargetFolder ? `"${leafOf(moveTargetFolder)}"` : 'Root'}`}
                aria-label="New folder name"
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
                onClick={handleMove}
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
