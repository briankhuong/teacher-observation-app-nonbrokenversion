import { patchServer, mergeForSave, fromServerRow } from "./db/localObservation";
import {
  DndContext,
  closestCenter,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { exportTeacherExcel } from "./exportTeacherExcel";
import { CanvasPad } from "./CanvasPad";
import React, { useEffect, useRef, useState, useCallback } from "react";
import { exportAdminExcel } from "./exportAdminExcel";
import { emailTeacherReport } from "./emailTeacherReport";
import { getOptimizedInkImage } from "./utils/imageOptimizer";
import { get, set, del } from 'idb-keyval';
import { INITIAL_INDICATORS } from "./constants";
import type {
  PerformanceRating,
  StrokePoint,
  Stroke,
  IndicatorState as BaseIndicatorState
} from "./constants";
type IndicatorState = BaseIndicatorState & {
  originalCommentText?: string | null;
  includeInTeacherPrep?: boolean;
  prep?: PrepEntry[];
  adminDone?: AdminDoneEntry[];
};
import {
  Pin,
  ArrowUpToLine,
  Download,
  Save,
  Sparkles,
  ClipboardList,
  FileSpreadsheet,
  ScanText,
  StickyNote,
  Loader2,
  ArrowLeft,
} from 'lucide-react';
import { stitchHandwritingBatches } from "./utils/imageStitcher";
import { transcribeWithGroq } from "./utils/transcribe";
import { GlossaryTool, loadGlossary } from "./GlossaryTool";
import { GaReview } from "./GaReview";
import { parseGaNotes, writeGaReport, clarifyGaItems, prepareTeacherNotes, prepStatus, currentSources, appendParagraph, removeParagraph } from "./utils/gaReport";
import type { GaCard, ClarifiedItem, ParsedItem, PrepEntry, PrepDraft, AdminDoneEntry } from "./utils/gaReport";
import { GaClarify } from "./GaClarify";
import { NextStepTextarea } from "./NextStepTextarea";
import { NextStepsManager } from "./NextStepsManager";
import { PrepPanel } from "./PrepPanel";
const CANVAS_HEIGHT_STORAGE_KEY = "canvas-pad-height";
const DEFAULT_CANVAS_HEIGHT = 300;
const MIN_CANVAS_HEIGHT = 100;
const TEXTAREA_HEIGHT_STORAGE_KEY = "textarea-height";
const DEFAULT_TEXTAREA_HEIGHT = 120;
const MIN_TEXTAREA_HEIGHT = 60;
const SIDEBAR_WIDTH_STORAGE_KEY = "sidebar-width";
const DEFAULT_SIDEBAR_WIDTH = 340;
const MIN_SIDEBAR_WIDTH = 300;
const MAX_SIDEBAR_WIDTH = 550;
function getPersistedSidebarWidth(): number {
  if (typeof window === "undefined") return DEFAULT_SIDEBAR_WIDTH;
  try {
    const raw = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : DEFAULT_SIDEBAR_WIDTH;
    return isNaN(parsed) ? DEFAULT_SIDEBAR_WIDTH : Math.max(MIN_SIDEBAR_WIDTH, Math.min(parsed, MAX_SIDEBAR_WIDTH));
  } catch (error) {
    console.error("Failed to read persisted sidebar width", error);
    return DEFAULT_SIDEBAR_WIDTH;
  }
}
function setPersistedSidebarWidth(width: number) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, width.toString());
  } catch (error) {
    console.error("Failed to write persisted sidebar width", error);
  }
}
function getPersistedCanvasHeight(): number {
  if (typeof window === "undefined") return DEFAULT_CANVAS_HEIGHT;
  try {
    const raw = localStorage.getItem(CANVAS_HEIGHT_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : DEFAULT_CANVAS_HEIGHT;
    return isNaN(parsed) ? DEFAULT_CANVAS_HEIGHT : Math.max(MIN_CANVAS_HEIGHT, parsed);
  } catch (error) {
    console.error("Failed to read persisted canvas height", error);
    return DEFAULT_CANVAS_HEIGHT;
  }
}
function cleanupOldDrafts(currentId: string): boolean {
  console.log("🧹 Attempting to clean up old local drafts...");
  let clearedCount = 0;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("obs-v1-") && !key.includes(currentId)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(key => {
      localStorage.removeItem(key);
      clearedCount++;
    });
    console.log(`🧹 Deleted ${clearedCount} old drafts to free space.`);
    return clearedCount > 0;
  } catch (e) {
    console.warn("Cleanup failed", e);
    return false;
  }
}
function setPersistedCanvasHeight(height: number) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CANVAS_HEIGHT_STORAGE_KEY, height.toString());
  } catch (error) {
    console.error("Failed to write persisted canvas height", error);
  }
}
function getPersistedTextareaHeight(): number {
  if (typeof window === "undefined") return DEFAULT_TEXTAREA_HEIGHT;
  try {
    const raw = localStorage.getItem(TEXTAREA_HEIGHT_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : DEFAULT_TEXTAREA_HEIGHT;
    return isNaN(parsed) ? DEFAULT_TEXTAREA_HEIGHT : Math.max(MIN_TEXTAREA_HEIGHT, parsed);
  } catch (error) {
    console.error("Failed to read persisted textarea height", error);
    return DEFAULT_TEXTAREA_HEIGHT;
  }
}
function setPersistedTextareaHeight(height: number) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(TEXTAREA_HEIGHT_STORAGE_KEY, height.toString());
  } catch (error) {
    console.error("Failed to write persisted textarea height", error);
  }
}
function getDiff(oldString: string | null | undefined = "", newString: string | null | undefined = "") {
  const oldWords = (oldString || "").split(/(\s+)/);
  const newWords = (newString || "").split(/(\s+)/);
  const dp: number[][] = Array(oldWords.length + 1).fill(null).map(() => Array(newWords.length + 1).fill(0));
  for (let i = 1; i <= oldWords.length; i++) {
    for (let j = 1; j <= newWords.length; j++) {
      if (oldWords[i - 1] === newWords[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  const result: { type: 'equal' | 'add' | 'remove', value: string }[] = [];
  let i = oldWords.length;
  let j = newWords.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldWords[i - 1] === newWords[j - 1]) {
      result.unshift({ type: 'equal', value: oldWords[i - 1] });
      i--; j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      result.unshift({ type: 'add', value: newWords[j - 1] });
      j--;
    } else if (i > 0 && (j === 0 || dp[i][j - 1] < dp[i - 1][j])) {
      result.unshift({ type: 'remove', value: oldWords[i - 1] });
      i--;
    }
  }
  return result;
}
function cleanTextForPreview(text: string): string {
  if (!text) return "";
  return text
    .split('\n')
    .map(line => {
      let cleaned = line.replace(/\[(OCR|Hints)\]/gi, "");
      cleaned = cleaned.replace(/\s*\(\s*GA\s*\)\s*$/i, "");
      return cleaned.trimEnd();
    })
    .join('\n');
}
const MERGE_SERVER_BASE = import.meta.env.VITE_MERGE_SERVER_BASE;
import {
  loadObservationFromDb,
  saveObservationToDb
} from "./db/observations";
import type {
  ObservationMetaForExport,
  IndicatorStateForExport,
  TeacherExportModel,
} from "./exportTeacherModel";
import { buildTeacherExportModel } from "./exportTeacherModel";
import { buildAdminExportModel } from "./exportAdminModel";
import type { AdminExportModel } from "./exportAdminModel";
import { polishTextWithGroq, polishBatchWithGroq, rephraseToneWithGroq, rephraseToneBatchWithGroq } from "./utils/gemini";
import { useAuth } from "./auth/AuthContext";
interface ObservationWorkspaceProps {
  observationMeta: {
    id: string;
    teacherName: string;
    schoolName: string;
    campus: string;
    unit: string;
    lesson: string;
    supportType: "Training" | "LVA" | "Visit";
    date: string;
    teacher_id?: string;
    grapeseed_id?: string | null;
  };
  onBack: () => void;
  isOnline: boolean;
  isSyncing: boolean;
  setIsSyncing: React.Dispatch<React.SetStateAction<boolean>>;
  headerVisible?: boolean;
}
interface OcrResult {
  text: string;
  confidence: number;
}
interface SavedObservationPayload {
  id: string;
  teacher_id?: string;
  grapeseed_id?: string | null;
  performance_rating?: PerformanceRating;
  meta: {
    teacherName: string;
    schoolName: string;
    campus: string;
    unit: string;
    lesson: string;
    supportType: "Training" | "LVA" | "Visit";
    date: string;
    teacher_id?: string;
    grapeseed_id?: string | null;
    teacherWorkbookUrl?: string | null;
    adminWorkbookUrl?: string | null;
    adminWorkbookViewUrl?: string | null;
    mergedTeacher?: { url: string; sheetName?: string; mergedAt?: string } | null;
    mergedAdmin?: { url: string; sheetName?: string; mergedAt?: string } | null;
  };
  indicators: IndicatorState[];
  status: "draft" | "saved";
  updatedAt: number;
  scratchpadText?: string;
  adminSummaryVN?: string | null;
  lastSync?: number;
  hasLocalEdits?: boolean;   // true when there are unsaved changes
  lastBackupTime?: number;   // timestamp of last successful push
}
const STORAGE_PREFIX = "obs-v1-";
async function strokesToPngBase64(strokes: Stroke[]): Promise<string> {
  if (!strokes.length) throw new Error("No strokes to convert");
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const stroke of strokes) {
    for (const p of stroke.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const padding = 40;
  const width = Math.max(1, (maxX - minX) + (padding * 2));
  const height = Math.max(1, (maxY - minY) + (padding * 2));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas not supported");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.translate(-minX + padding, -minY + padding);
  for (const stroke of strokes) {
    if (!stroke.points.length) continue;
    ctx.beginPath();
    ctx.lineWidth = stroke.size || 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000000";
    const first = stroke.points[0];
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  }
  const dataUrl = canvas.toDataURL("image/jpeg", 0.6);
  return dataUrl.split(",")[1];
}
/**
 * runOcrOnStrokes with Automatic Retry logic
 */
async function runOcrOnStrokes(strokes: Stroke[]): Promise<OcrResult> {
  if (!MERGE_SERVER_BASE) {
    console.error("VITE_MERGE_SERVER_BASE is missing. Cannot perform OCR.");
    return { text: "Error: Server base URL is not configured.", confidence: 0 };
  }
  const MAX_RETRIES = 2;
  let lastError = "";
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeoutDuration = attempt === 1 ? 15000 : 20000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutDuration);
    try {
      console.log(`OCR Attempt ${attempt}/${MAX_RETRIES}...`);
      const imageBase64 = await strokesToPngBase64(strokes);
      const response = await fetch(`${MERGE_SERVER_BASE}/api/ocr-gemini`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64 }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }
      const data: { text?: string; confidence?: number } = await response.json();
      return {
        text: data.text ?? "",
        confidence: typeof data.confidence === "number" ? data.confidence : 0.7,
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      lastError = err.name === 'AbortError' ? "Network Timeout" : err.message;
      console.warn(`OCR Attempt ${attempt} failed: ${lastError}`);
      if (attempt < MAX_RETRIES) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }
  }
  return {
    text: `Error: OCR failed after ${MAX_RETRIES} attempts. (${lastError})`,
    confidence: 0
  };
}
function normalizeIndicators(raw: any): IndicatorState[] {
  const data = Array.isArray(raw) ? raw : (raw?.indicators || []);
  return data.map((ind: any, index: number) => ({
    ...ind,
    sortOrder: typeof ind.sortOrder === 'number' ? ind.sortOrder : (index + 1) * 1000
  }));
}
function hasUserProgress(indicators: IndicatorState[]): boolean {
  return indicators.some(ind => {
    const hasMark = ind.good || ind.growth || ind.favorite;
    const hasComment = ind.commentText.trim().length > 0;
    const hasInk = ind.strokes?.some(s => s.points && s.points.length > 0);
    return hasMark || hasComment || hasInk;
  });
}
export const ObservationWorkspaceShell: React.FC<
  ObservationWorkspaceProps
> = ({ observationMeta, onBack, isOnline, isSyncing, setIsSyncing, headerVisible }) => {
  const { user } = useAuth();
  const [indicators, setIndicators] =
    useState<IndicatorState[]>(INITIAL_INDICATORS as IndicatorState[]);
  const [openRowIds, setOpenRowIds] = useState<Set<string>>(new Set([indicators[0]?.id]));
  const [activeRowId, setActiveRowId] = useState<string | null>(indicators[0]?.id || null);
  const [pinnedRowIds, setPinnedRowIds] = useState<Set<string>>(new Set());
  const handleRowToggle = (id: string) => {
    setOpenRowIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (!pinnedRowIds.has(id)) next.delete(id);
      } else {
        next.forEach(openId => {
          if (!pinnedRowIds.has(openId)) next.delete(openId);
        });
        next.add(id);
      }
      return next;
    });
    setActiveRowId(id);
  };
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setIndicators((items) => {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over.id);
      const newArray = arrayMove(items, oldIndex, newIndex);
      const prevItem = newArray[newIndex - 1] as any;
      const nextItem = newArray[newIndex + 1] as any;
      let newOrder: number;
      if (!prevItem) newOrder = nextItem.sortOrder / 2;
      else if (!nextItem) newOrder = prevItem.sortOrder + 1000;
      else newOrder = (prevItem.sortOrder + nextItem.sortOrder) / 2;
      (newArray[newIndex] as any).sortOrder = newOrder;
      isDirtyRef.current = true;
      return newArray;
    });
  };
  const handleSendToTop = useCallback((id: string) => {
    setIndicators((prev) => {
      const currentMin = Math.min(...prev.map(i => (i as any).sortOrder || 0));
      const newTopOrder = currentMin - 1000;
      const nextArray = prev.map(ind =>
        ind.id === id ? { ...ind, sortOrder: newTopOrder } : ind
      );
      isDirtyRef.current = true;
      return nextArray;
    });
  }, []);
  const handleToggleAll = () => {
    const allIds = indicators.map(ind => ind.id);
    const isEverythingOpen = openRowIds.size === indicators.length;
    if (isEverythingOpen) {
      setOpenRowIds(new Set());
      setPinnedRowIds(new Set());
      setActiveRowId(null);
    } else {
      setOpenRowIds(new Set(allIds));
    }
  };
  const togglePin = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setPinnedRowIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const trainerName =
    user?.user_metadata?.full_name ||
    user?.user_metadata?.name ||
    user?.user_metadata?.display_name ||
    (user?.email ? user.email.split('@')[0] : "GrapeSEED Trainer");
  const { teacherName, schoolName, campus, unit, lesson, supportType, date, teacher_id, grapeseed_id } = observationMeta;
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showCodes, setShowCodes] = useState(false);
  const [showBatchResultModal, setShowBatchResultModal] = useState(false);
  const [batchResult, setBatchResult] = useState<{
    changed: { id: string; number: string; title: string }[];
    unchanged: { id: string; number: string; title: string }[];
  } | null>(null);
  const [batchCandidates, setBatchCandidates] = useState<{ id: string, number: string, title: string, text: string }[]>([]);
  const [isAiPolishing, setIsAiPolishing] = useState(false);
  // 🆕 Tone / Humble-Inquiry suggestions: { [indicatorId]: { changed, revised } }
  const [toneSuggestions, setToneSuggestions] = useState<Record<string, { changed: boolean; revised?: string }>>({});
  const [toneModalTarget, setToneModalTarget] = useState<{ id: string; index: number } | null>(null);
  const storageKey = `${STORAGE_PREFIX}${observationMeta.id}`;
  const [isCanvasVisible, setIsCanvasVisible] = useState(true);
  const [textAreaHeight, setTextAreaHeight] = useState(getPersistedTextareaHeight);
  const [isTextareaResizing, setIsTextareaResizing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [canvasHeight, setCanvasHeight] = useState(getPersistedCanvasHeight);
  const [isResizing, setIsResizing] = useState(false);
  const canvasWrapperRef = useRef<HTMLDivElement>(null);
  const startYRef = useRef(0);
  const startHeightRef = useRef(0);
  const [lastServerVersion, setLastServerVersion] = useState<number>(0);
  const lastServerVersionRef = useRef(lastServerVersion);
  const [isResizerLocked, setIsResizerLocked] = useState(false);
  const [isCanvasLocked, setIsCanvasLocked] = useState(false);
  const [isBatchOcrRunning, setIsBatchOcrRunning] = useState(false);
  const [batchOcrProgress, setBatchOcrProgress] = useState("");
  const [rescuedIds, setRescuedIds] = useState<{ teacher_id?: string; grapeseed_id?: string | null }>({});
  const [isMetadataReady, setIsMetadataReady] = useState(false);
  const extractIds = (text: string): string[] => {
    const matches = text.match(/\d+\.\d+/g);
    return matches ? matches : [];
  };
  const handleConvertAllInk = async () => {
    setOcrError(null);
    if (isBatchOcrRunning) return;
    const candidates = indicators.filter(ind => {
      const hasInk = ind.strokes?.some(s => s.points && s.points.length > 0);
      return hasInk && !ind.ocrUsed;
    });
    if (candidates.length === 0) {
      alert("No new handwriting found to convert.");
      return;
    }
    if (!window.confirm(`Found ${candidates.length} items with handwriting. Convert them all?`)) {
      return;
    }
    setIsBatchOcrRunning(true);
    setBatchOcrProgress("Preparing images...");
    try {
      const stitchItems = candidates.map(ind => ({
        id: ind.number,
        strokes: ind.strokes
      }));
      const batches = await stitchHandwritingBatches(stitchItems, 6);
      let processedCount = 0;
      let successCount = 0;
      const newUpdates: Record<string, Partial<IndicatorState>> = {};
      for (let i = 0; i < batches.length; i++) {
        setBatchOcrProgress(`Processing batch ${i + 1} of ${batches.length}...`);
        const batch = batches[i];
        let attempts = 0;
        let success = false;
        let delay = 2000;
        while (attempts < 5 && !success) {
          try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 45000);
            const response = await fetch(`${MERGE_SERVER_BASE}/api/ocr-gemini`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                imageBase64: batch.imageBase64,
                isBatch: true
              }),
              signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (response.status === 503) {
              console.warn(`Batch ${i} - Server overloaded (503). Retrying...`);
              await new Promise(r => setTimeout(r, delay));
              delay *= 2;
              attempts++;
              continue;
            }
            if (!response.ok) {
              const errText = await response.text().catch(() => "Unknown error");
              throw new Error(`HTTP ${response.status}: ${errText}`);
            }
            const data = await response.json();
            const resultsMap = data.results || {};
            Object.entries(resultsMap).forEach(([key, text]) => {
              const strText = text as string;
              if (!strText) return;
              const aiIds = extractIds(key);
              const targets = indicators.filter(ind => {
                const indIds = extractIds(ind.number);
                return indIds.some(id => aiIds.includes(id));
              });
              if (targets.length === 0) {
                console.warn(`FAILED MATCH: Key "${key}" (IDs: ${aiIds}) matched nothing.`);
              }
              targets.forEach(originalInd => {
                const existing = originalInd.commentText.trim();
                if (existing.includes(strText)) return;
                const combined = existing
                  ? `${existing}\n\n[OCR]\n${strText}`
                  : `[OCR]\n${strText}`;
                newUpdates[originalInd.id] = {
                  commentText: combined,
                  ocrUsed: true,
                  ocrPendingReview: true,
                  ocrLastRunAt: Date.now()
                };
                successCount++;
              });
            });
            success = true;
            processedCount += batch.idsInBatch.length;
          } catch (err: any) {
            console.warn(`Batch ${i} attempt ${attempts + 1} failed:`, err);
            attempts++;
            await new Promise(r => setTimeout(r, 2000));
          }
        }
      }
      if (Object.keys(newUpdates).length > 0) {
        setIndicators(prev => prev.map(ind => {
          if (newUpdates[ind.id]) {
            return { ...ind, ...newUpdates[ind.id] };
          }
          return ind;
        }));
        isDirtyRef.current = true;
        alert(`Successfully converted ${successCount} items!`);
      } else {
        if (processedCount > 0) {
          alert(`OCR Finished. AI found text, but we couldn't match it to your indicators.\n\nCheck Console (F12) for details.`);
        } else {
          alert("OCR failed to process any items.");
        }
      }
    } catch (err) {
      console.error("Batch OCR System Failure", err);
      alert("An unexpected error occurred.");
    } finally {
      setIsBatchOcrRunning(false);
      setBatchOcrProgress("");
    }
  };
  const [sidebarWidth, setSidebarWidth] = useState(getPersistedSidebarWidth);
  const [isSidebarResizing, setIsSidebarResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const startSidebarResize = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (isResizerLocked) return;
    e.preventDefault();
    setIsSidebarResizing(true);
  }, [isResizerLocked]);
  const doSidebarResize = useCallback(
    (e: MouseEvent | TouchEvent) => {
      if (!isSidebarResizing) return;
      const clientX = (e as MouseEvent).clientX ?? (e as TouchEvent).touches[0].clientX;
      let newWidth = clientX;
      newWidth = Math.max(MIN_SIDEBAR_WIDTH, Math.min(newWidth, MAX_SIDEBAR_WIDTH));
      setSidebarWidth(newWidth);
    },
    [isSidebarResizing]
  );
  const stopSidebarResize = useCallback(() => {
    if (isSidebarResizing) {
      setIsSidebarResizing(false);
      setPersistedSidebarWidth(sidebarWidth);
      window.dispatchEvent(new Event("resize"));
    }
  }, [isSidebarResizing, sidebarWidth]);
  useEffect(() => {
    if (isSidebarResizing) {
      window.addEventListener("mousemove", doSidebarResize);
      window.addEventListener("mouseup", stopSidebarResize);
      window.addEventListener("touchmove", doSidebarResize);
      window.addEventListener("touchend", stopSidebarResize);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    } else {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    return () => {
      window.removeEventListener("mousemove", doSidebarResize);
      window.removeEventListener("mouseup", stopSidebarResize);
      window.removeEventListener("touchmove", doSidebarResize);
      window.removeEventListener("touchend", stopSidebarResize);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isSidebarResizing, doSidebarResize, stopSidebarResize]);
  useEffect(() => {
    lastServerVersionRef.current = lastServerVersion;
  }, [lastServerVersion]);
  const doCanvasResize = useCallback(
    (e: MouseEvent | TouchEvent) => {
      if (!isResizing || !canvasWrapperRef.current) return;
      const currentY =
        (e as MouseEvent).clientY ?? (e as TouchEvent).touches[0].clientY;
      const rect = canvasWrapperRef.current.getBoundingClientRect();
      let newHeight = currentY - rect.top;
      newHeight = Math.max(MIN_CANVAS_HEIGHT, newHeight);
      setCanvasHeight(newHeight);
    },
    [isResizing]
  );
  const stopCanvasResize = useCallback(() => {
    if (isResizing) {
      setIsResizing(false);
      setPersistedCanvasHeight(canvasHeight);
      window.dispatchEvent(new Event("resize"));
    }
  }, [isResizing, canvasHeight]);
  const startCanvasResize = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      if (isCanvasLocked) return;
      const isMouseEvent = (e as React.MouseEvent).button !== undefined;
      if (isMouseEvent && (e as React.MouseEvent).button !== 0) return;
      if ((e as React.TouchEvent).touches) {
        e.preventDefault();
      }
      const currentY =
        (e as React.MouseEvent).clientY ?? (e as React.TouchEvent).touches[0].clientY;
      startYRef.current = currentY;
      startHeightRef.current = canvasHeight;
      setIsResizing(true);
    },
    [canvasHeight, isCanvasLocked]
  );
  const doTextareaResize = useCallback(
    (e: MouseEvent | TouchEvent) => {
      if (!isTextareaResizing || !textareaRef.current) return;
      const currentY =
        (e as MouseEvent).clientY ?? (e as TouchEvent).touches[0].clientY;
      const rect = textareaRef.current.getBoundingClientRect();
      let newHeight = currentY - rect.top;
      newHeight = Math.max(MIN_TEXTAREA_HEIGHT, newHeight);
      setTextAreaHeight(newHeight);
    },
    [isTextareaResizing]
  );
  const stopTextareaResize = useCallback(() => {
    if (isTextareaResizing) {
      setIsTextareaResizing(false);
      setPersistedTextareaHeight(textAreaHeight);
    }
  }, [isTextareaResizing, textAreaHeight]);
  const startTextareaResize = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      const isMouseEvent = (e as React.MouseEvent).button !== undefined;
      if (isMouseEvent && (e as React.MouseEvent).button !== 0) return;
      if ((e as React.TouchEvent).touches) {
        e.preventDefault();
      }
      setIsTextareaResizing(true);
    },
    []
  );
  useEffect(() => {
    if (isResizing) {
      window.addEventListener("mousemove", doCanvasResize);
      window.addEventListener("mouseup", stopCanvasResize);
      window.addEventListener("touchmove", doCanvasResize);
      window.addEventListener("touchend", stopCanvasResize);
    }
    if (isTextareaResizing) {
      window.addEventListener("mousemove", doTextareaResize);
      window.addEventListener("mouseup", stopTextareaResize);
      window.addEventListener("touchmove", doTextareaResize);
      window.addEventListener("touchend", stopTextareaResize);
    }
    return () => {
      window.removeEventListener("mousemove", doCanvasResize);
      window.removeEventListener("mouseup", stopCanvasResize);
      window.removeEventListener("touchmove", doCanvasResize);
      window.removeEventListener("touchend", stopCanvasResize);
      window.removeEventListener("mousemove", doTextareaResize);
      window.removeEventListener("mouseup", stopTextareaResize);
      window.removeEventListener("touchmove", doTextareaResize);
      window.removeEventListener("touchend", stopTextareaResize);
    };
  }, [
    isResizing, doCanvasResize, stopCanvasResize,
    isTextareaResizing, doTextareaResize, stopTextareaResize
  ]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [observationStatus, setObservationStatus] = useState<"draft" | "saved">(
    "draft"
  );
  const [saveStatus, setSaveStatus] = useState<"idle" | "saved">("saved");
  const isLocked = observationStatus === "saved";
  const [isBad, setIsBad] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [adminSummaryVN, setAdminSummaryVN] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [filterMode, setFilterMode] = useState<"all" | "good" | "growth" | "favorites">(
    "all"
  );
  const [expandedDesc, setExpandedDesc] = useState<Record<string, boolean>>({});
  const [scratchpadText, setScratchpadText] = useState<string>("");
  const [showScratchpad, setShowScratchpad] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const saveTimeoutRef = useRef<number | null>(null);
  const [showAdminPreview, setShowAdminPreview] = useState(false);
  const [adminPreview, setAdminPreview] = useState<AdminExportModel | null>(null);
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const transcriptionTargetRef = useRef<'indicator' | 'admin'>('indicator');
  const isDirtyRef = useRef(false);
  const scrollToIndicatorRef = useRef<string | null>(null);
  useEffect(() => {
    if (indicators.length === 0) return;
    if (activeIndex >= indicators.length) {
      setActiveIndex(0);
    }
  }, [indicators.length, activeIndex]);
  const active =
    indicators[activeIndex] ?? indicators[0] ?? INITIAL_INDICATORS[0];
  useEffect(() => {
    async function hydrateIds() {
      try {
        const masterList = await get<any[]>("dashboard_backup_list");
        if (Array.isArray(masterList)) {
          const match = masterList.find((obs) => obs.id === observationMeta.id);
          if (match) {
            const tId = match.teacher_id || match.meta?.teacher_id;
            const gId = match.grapeseed_id || match.meta?.grapeseed_id;
            if (tId || gId) {
              console.log(`🎯 Hydrated IDs for ${observationMeta.id}:`, { tId, gId });
              setRescuedIds({
                teacher_id: tId,
                grapeseed_id: gId
              });
            }
          }
        }
      } catch (e) {
        console.warn("Hydration failed", e);
      } finally {
        setIsMetadataReady(true);
      }
    }
    hydrateIds();
  }, [observationMeta.id]);
  useEffect(() => {
    if (!scrollToIndicatorRef.current) return;
    const targetId = scrollToIndicatorRef.current;
    scrollToIndicatorRef.current = null;
    const el = document.querySelector(`[data-indicator-id="${targetId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [openRowIds, activeIndex]);
  useEffect(() => {
    let cancelled = false;
    async function load() {
      // 1. Always read IndexedDB first – the local master copy
      let localData: SavedObservationPayload | undefined;
      try {
        localData = await get<SavedObservationPayload>(storageKey);
        if (!localData) {
          const rawLegacy = localStorage.getItem(storageKey);
          if (rawLegacy) {
            console.log('♻️ Migrating data from LocalStorage to IndexedDB...');
            localData = JSON.parse(rawLegacy);
            await set(storageKey, localData);
          }
        }
      } catch (err) {
        console.error('Local read error', err);
      }
      if (cancelled) return;
      // 2. If local data exists, normalise and display it immediately
      if (localData) {
        const normalisedIndicators = normalizeIndicators(localData.indicators);
        setIndicators(normalisedIndicators);
        setObservationStatus(localData.status ?? 'draft');
        setScratchpadText(localData.scratchpadText ?? '');
        setAdminSummaryVN(localData.adminSummaryVN ?? null);
        if (localData.lastSync) setLastServerVersion(localData.lastSync);
        return; // 🛑 Stop here – never overwrite with server automatically
      }
      // 3. No local data? Fall back to server (brand‑new record that was never saved locally)
      if (navigator.onLine) {
        try {
          const row = await loadObservationFromDb(observationMeta.id);
          if (cancelled) return;
          const normalised = normalizeIndicators(row.indicators);
          setIndicators(normalised.length ? normalised : INITIAL_INDICATORS);
          setObservationStatus(row.status ?? 'draft');
          setAdminSummaryVN(row.admin_summary_vn ?? null);
          setLastServerVersion(new Date(row.updated_at).getTime());
          // Lưu mốc ngay, nếu không lần autosave đầu sẽ có lastSync = 0
          await set(storageKey, fromServerRow({ ...row, indicators: normalised.length ? normalised : INITIAL_INDICATORS }));
        } catch (err) {
          console.warn('Server fallback failed – starting fresh');
          if (!cancelled) setIndicators(INITIAL_INDICATORS);
        }
      } else {
        if (!cancelled) setIndicators(INITIAL_INDICATORS);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [storageKey, observationMeta.id]);
  const persistObservation = React.useCallback(
    async (payload: SavedObservationPayload) => {
      if (!isMetadataReady) return;
      setSyncError(null);
      try {
        const existingOnDisk = await get<SavedObservationPayload>(storageKey);
        const safeTeacherId = payload.teacher_id || rescuedIds.teacher_id || existingOnDisk?.teacher_id || existingOnDisk?.meta?.teacher_id;
        const safeGrapeSeedId = payload.grapeseed_id || rescuedIds.grapeseed_id || existingOnDisk?.grapeseed_id || existingOnDisk?.meta?.grapeseed_id;
        const safePayload = mergeForSave(existingOnDisk, {
          ...payload,
          teacher_id: safeTeacherId,
          grapeseed_id: safeGrapeSeedId,
          meta: { ...payload.meta, teacher_id: safeTeacherId, grapeseed_id: safeGrapeSeedId },
        }) as SavedObservationPayload;
        await set(storageKey, safePayload);
        setLastSavedAt(safePayload.updatedAt);
        setSaveStatus("saved");
        isDirtyRef.current = false;
        if (safeTeacherId && !payload.teacher_id) {
          console.log("🩹 ID Rescued during save:", safeTeacherId);
        }
      } catch (err: any) {
        console.error("Failed to write to IndexedDB", err);
        setSyncError("Disk Full");
      }
    },
    [storageKey, rescuedIds, isMetadataReady]
  );
  const isFirstRun = useRef(true);
  const handleBatchPolishClick = () => {
    const candidates = indicators
      .filter(
        (ind) =>
          ind.commentText.trim().length > 3 &&
          !ind.aiPendingReview &&
          !ind.ocrPendingReview
      )
      .map(ind => ({
        id: ind.id,
        number: ind.number,
        title: ind.title,
        text: ind.commentText
      }));
    if (candidates.length === 0) {
      alert("No unpolished comments found! (Already polished items are skipped)");
      return;
    }
    setBatchCandidates(candidates);
    setShowBatchModal(true);
  };
  const executeBatchPolish = async () => {
    setIsAiPolishing(true);
    setShowBatchModal(false);
    try {
      const freshCandidates = indicators
        .filter(ind => ind.commentText.trim().length > 3 && !ind.aiPendingReview && !ind.ocrPendingReview)
        .map(ind => ({ id: ind.id, number: ind.number, title: ind.title, text: ind.commentText }));
      if (freshCandidates.length === 0) {
        alert("No unpolished comments found – all indicators are either empty, already polished, or need OCR review.");
        setIsAiPolishing(false);
        return;
      }
      const results = await polishBatchWithGroq(freshCandidates);
      const changed: { id: string; number: string; title: string }[] = [];
      const unchanged: { id: string; number: string; title: string }[] = [];
      setIndicators(prev => prev.map(ind => {
        const polishedText = results[ind.id];
        if (!polishedText) {
          unchanged.push({ id: ind.id, number: ind.number, title: ind.title });
          return ind;
        }
        const isAlreadyReviewing = ind.aiPendingReview;
        const historyToKeep = isAlreadyReviewing ? ind.originalCommentText : ind.commentText;
        const hasActualChange = polishedText.trim() !== ind.commentText.trim();
        if (hasActualChange) {
          changed.push({ id: ind.id, number: ind.number, title: ind.title });
          return {
            ...ind,
            originalCommentText: historyToKeep,
            commentText: polishedText,
            aiPendingReview: true
          };
        } else {
          unchanged.push({ id: ind.id, number: ind.number, title: ind.title });
          return isAlreadyReviewing ? { ...ind, aiPendingReview: false, originalCommentText: null } : ind;
        }
      }));
      isDirtyRef.current = true;
      // 🆕 Fire tone/humble-inquiry check for the whole batch, all at once, in the background.
      const toneCandidates = changed.map(c => ({ id: c.id, text: results[c.id] }));
      if (toneCandidates.length > 0) {
        rephraseToneBatchWithGroq(toneCandidates)
          .then(toneResults => {
            setToneSuggestions(prev => ({ ...prev, ...toneResults }));
          })
          .catch(err => {
            console.warn("Batch tone rephrase check failed (non-blocking):", err);
          });
      }
      setBatchResult({ changed, unchanged });
      setShowBatchResultModal(true);
    } catch (err: any) {
      console.error("Batch polish failed", err);
      alert("Batch polish failed. Please try doing them individually.");
    } finally {
      setIsAiPolishing(false);
    }
  };
  const handleManualSave = async () => {
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    const storageKey = `${STORAGE_PREFIX}${observationMeta.id}`;
    const existingOnDisk = await get<SavedObservationPayload>(storageKey);
    const lastSyncReceipt = existingOnDisk?.lastSync || lastServerVersionRef.current || 0;
    const newPayload: SavedObservationPayload = {
      id: observationMeta.id,
      teacher_id: rescuedIds.teacher_id || teacher_id,
      grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id,
      meta: {
        ...observationMeta,
        teacher_id: rescuedIds.teacher_id || teacher_id,
        grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id
      },
      indicators,
      performance_rating: indicators[0]?.performance_rating || null,
      status: observationStatus,
      updatedAt: Date.now(),
      scratchpadText,
      adminSummaryVN
    };
    persistObservation(newPayload);
  };
  const handleExportObservation = () => {
    const payload: SavedObservationPayload = {
      id: observationMeta.id,
      teacher_id: rescuedIds.teacher_id || teacher_id,
      grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id,
      meta: {
        ...observationMeta,
        teacher_id: rescuedIds.teacher_id || teacher_id,
        grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id
      },
      indicators,
      performance_rating: indicators[0]?.performance_rating || null,
      status: observationStatus,
      updatedAt: Date.now(),
      scratchpadText,
      adminSummaryVN,
    };
    const dataStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `observation-${observationMeta.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const handleAdminReviewSave = async () => {
    if (!adminPreview) return;
    const translatedSummary = adminPreview.trainerSummary;
    try {
      await patchServer(observationMeta.id, {
        columns: { admin_summary_vn: translatedSummary },
        local: { adminSummaryVN: translatedSummary },
      });
      setAdminSummaryVN(translatedSummary);
      const payload: SavedObservationPayload = {
        id: observationMeta.id,
        teacher_id: rescuedIds.teacher_id || teacher_id,
        grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id,
        meta: {
          ...observationMeta,
          teacher_id: rescuedIds.teacher_id || teacher_id,
          grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id
        },
        indicators,
        status: observationStatus,
        updatedAt: Date.now(),
        scratchpadText,
        adminSummaryVN: translatedSummary,
        lastSync: lastServerVersionRef.current,
      };
      persistObservation(payload);
      alert("✅ Translated Summary Saved!");
    } catch (err) {
      console.error("Admin Review Save failed", err);
      alert("❌ Save failed. Check console for details.");
    }
  };
  const handleBackToDashboard = () => {
    if (isDirtyRef.current || canvasDirty) {
      const payload: SavedObservationPayload = {
        id: observationMeta.id,
        teacher_id: rescuedIds.teacher_id || teacher_id,
        grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id,
        meta: {
          ...observationMeta,
          teacher_id: rescuedIds.teacher_id || teacher_id,
          grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id
        },
        indicators,
        performance_rating: indicators[0]?.performance_rating || null,
        status: observationStatus,
        updatedAt: Date.now(),
        scratchpadText,
        adminSummaryVN,
      };
      persistObservation(payload);
    }
    setShowBackupModal(true);
  };
  const handleToggleLock = () => {
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    const nextStatus: "draft" | "saved" =
      observationStatus === "draft" ? "saved" : "draft";
    const payload: SavedObservationPayload = {
      id: observationMeta.id,
      teacher_id: rescuedIds.teacher_id || teacher_id,
      grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id,
      meta: {
        ...observationMeta,
        teacher_id: rescuedIds.teacher_id || teacher_id,
        grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id
      },
      indicators,
      performance_rating: indicators[0]?.performance_rating || null,
      status: nextStatus,
      updatedAt: Date.now(),
      scratchpadText,
      adminSummaryVN,
    };
    persistObservation(payload);
    setObservationStatus(nextStatus);
  };
  const handleEmailTeacher = async () => {
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    const emailFromMeta =
      (observationMeta as any).teacherEmail ||
      (observationMeta as any).email ||
      "";
    const teacherEmail =
      emailFromMeta ||
      window.prompt("Teacher email address?", "")?.trim() ||
      "";
    if (!teacherEmail) {
      alert("No teacher email provided.");
      return;
    }
    const metaForExport: ObservationMetaForExport = {
      teacherName,
      schoolName,
      campus,
      unit,
      lesson,
      supportType,
      date,
    };
    const exportIndicators: IndicatorStateForExport[] = indicators.map((ind) => ({
      id: ind.id,
      number: ind.number,
      title: ind.title,
      description: ind.description,
      good: ind.good,
      growth: ind.growth,
      commentText: ind.commentText,
      includeInTrainerSummary: !!ind.includeInTrainerSummary,
    }));
    const model = buildTeacherExportModel(metaForExport, exportIndicators, trainerName);
    try {
      await emailTeacherReport({
        teacherEmail,
        teacherName,
        model,
      });
      alert("Teacher report emailed successfully.");
    } catch (err) {
      console.error(err);
      alert("Could not email teacher report. Check console for details.");
    }
  };
  const handleExportTeacher = async () => {
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    const metaForExport: ObservationMetaForExport = {
      teacherName,
      schoolName,
      campus,
      unit,
      lesson,
      supportType,
      date,
    };
    const exportIndicators: IndicatorStateForExport[] = indicators.map((ind) => ({
      id: ind.id,
      number: ind.number,
      title: ind.title,
      description: ind.description,
      good: ind.good,
      growth: ind.growth,
      commentText: ind.commentText,
    }));
    const model = buildTeacherExportModel(metaForExport, exportIndicators, trainerName);
    await exportTeacherExcel(model);
  };
  const handleExportAdmin = async () => {
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    const metaForExport: ObservationMetaForExport = {
      teacherName,
      schoolName,
      campus,
      unit,
      lesson,
      supportType,
      date: observationMeta.date,
    };
    const exportIndicators: IndicatorStateForExport[] = indicators.map((ind) => ({
      id: ind.id,
      number: ind.number,
      title: ind.title,
      description: ind.description,
      good: ind.good,
      growth: ind.growth,
      commentText: ind.commentText,
      includeInTrainerSummary: ind.includeInTrainerSummary ?? false,
    }));
    const baseModel = buildAdminExportModel(metaForExport, exportIndicators, trainerName);
    const modelToExport =
      adminPreview && showAdminPreview
        ? {
          ...baseModel,
          rows: adminPreview.rows,
          trainerSummary: adminPreview.trainerSummary,
        }
        : baseModel;
    await exportAdminExcel(modelToExport);
  };
  const handleMarkAllReviewed = () => {
    const newIndicators = indicators.map(ind => ({
      ...ind,
      ocrPendingReview: false,
      aiPendingReview: false
    }));
    setIndicators(newIndicators);
    isDirtyRef.current = true;
    const payload: SavedObservationPayload = {
      id: observationMeta.id,
      meta: { teacherName, teacher_id, grapeseed_id, schoolName, campus, unit, lesson, supportType, date },
      indicators: newIndicators,
      status: observationStatus,
      updatedAt: Date.now(),
      scratchpadText,
      adminSummaryVN,
      lastSync: lastServerVersionRef.current,
    };
    persistObservation(payload);
  };
  const handleAdminPreview = async () => {
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    const hasSummaryCandidates = indicators.some((i) => i.includeInTrainerSummary);
    if (!hasSummaryCandidates) {
      alert("Please check 'Include in Summary' for at least one indicator.");
      return;
    }
    const metaForExport: ObservationMetaForExport = {
      teacherName,
      schoolName,
      campus,
      unit,
      lesson,
      supportType,
      date: observationMeta.date,
    };
    const exportIndicators: IndicatorStateForExport[] = indicators.map((ind) => ({
      id: ind.id,
      number: ind.number,
      title: ind.title,
      description: ind.description,
      good: ind.good,
      growth: ind.growth,
      commentText: ind.commentText,
      includeInTrainerSummary: !!ind.includeInTrainerSummary,
    }));
    const freshModel = buildAdminExportModel(metaForExport, exportIndicators, trainerName);
    const finalModel = {
      ...freshModel,
      trainerSummary: adminSummaryVN || "",
    };
    setAdminPreview(finalModel);
    setGaCards([]);
    setShowAdminPreview(true);
    setIsCanvasVisible(false);
    setClarifyItems([]);
  };
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [gaCards, setGaCards] = useState<GaCard[]>([]);
  const [clarifyItems, setClarifyItems] = useState<ClarifiedItem[]>([]);
  const [prepDrafts, setPrepDrafts] = useState<PrepDraft[]>([]);
  const [isPreparing, setIsPreparing] = useState(false);
  const handleGenerateAiSummary = async () => {
    if (!adminPreview) return;
    const { items, errors } = parseGaNotes(indicators);
    if (errors.length) return alert(errors.join("\n"));
    if (!items.length) return alert("Chưa tick mục nào có nội dung.");
    const fresh = items.filter(it =>
      !(indicators.find(x => x.number === it.indicator)?.adminDone || []).some(d => d.source === it.source));
    if (!fresh.length) return alert("Tất cả các điểm đã nằm trong báo cáo.");
    setIsGeneratingSummary(true);
    try {
      const done: ClarifiedItem[] = [];
      const todo: ParsedItem[] = [];
      for (const it of fresh) {
        const p = indicators.find(x => x.number === it.indicator)?.prep?.find(e => e.source === it.source);
        if (!p) { todo.push(it); continue; }
        const f = { evidence: p.evidence, impact: p.impact, nextSteps: p.nextSteps };
        done.push({ ...it, ...f, original: f, questions: [], warnings: [], confirmed: true });
      }
      setGaCards([]);
      if (!todo.length) return await writeConfirmed(done);
      const { items: clarified } = await clarifyGaItems(MERGE_SERVER_BASE, todo);
      setClarifyItems([...done, ...clarified]);
    } catch (err) {
      console.error(err);
      alert("Không làm rõ được ghi chú.");
    } finally {
      setIsGeneratingSummary(false);
    }
  };
  const writeConfirmed = async (confirmed: ClarifiedItem[]) => {
    setIsGeneratingSummary(true);
    try {
      const items = confirmed.map(({ id, indicator, context, evidence, impact, nextSteps, source }) =>
        ({ id, indicator, context, evidence, impact, nextSteps, source }));
      const { cards } = await writeGaReport(MERGE_SERVER_BASE, items, await loadGlossary());
      setClarifyItems([]);
      setGaCards(cards);          // không còn xoá ô báo cáo
    } catch (err) {
      console.error(err);
      alert("Không tạo được báo cáo.");
    } finally {
      setIsGeneratingSummary(false);
    }
  };
  const regenerateCard = async (c: GaCard) => {
    const { id, indicator, context, evidence, impact, nextSteps, source } = c;
    const item = {
      id, indicator, context, evidence, impact, nextSteps, source,
      previous: c.text, feedback: [c.feedback, ...c.warnings].filter(Boolean).join("; ")
    };
    try {
      const { cards } = await writeGaReport(MERGE_SERVER_BASE, [item], await loadGlossary());
      setGaCards(prev => prev.map(x => x.id === id ? { ...cards[0], feedback: "" } : x));
    } catch (e) {
      console.error(e);
      alert("Không viết lại được.");
    }
  };
  const addToReport = (card: GaCard) => {
    const text = card.text.trim();
    if (!text) return;
    const para = `- ${text}`;
    setAdminPreview(prev => prev ? { ...prev, trainerSummary: appendParagraph(prev.trainerSummary, para) } : prev);
    setAdminSummaryVN(prev => appendParagraph(prev, para));
    if (card.source) {
      setIndicators(prev => prev.map(ind => ind.number === card.indicator
        ? {
          ...ind, adminDone: [...(ind.adminDone || []).filter(d => d.source !== card.source),
          { source: card.source!, text: para, addedAt: Date.now() }]
        }
        : ind));
    }
    setGaCards(prev => prev.filter(c => c.id !== card.id));
    isDirtyRef.current = true;
  };
  const undoReport = (d: { indicator: string; source: string; text: string }) => {
    const removed = removeParagraph(adminPreview?.trainerSummary, d.text);
    if (removed === null) {
      alert("Đoạn này đã được sửa tay trong ô báo cáo nên app không tự xoá được. Hãy xoá tay nếu cần.");
    } else {
      setAdminPreview(prev => prev ? { ...prev, trainerSummary: removed } : prev);
      setAdminSummaryVN(removed);
    }
    setIndicators(prev => prev.map(ind => ind.number === d.indicator
      ? { ...ind, adminDone: (ind.adminDone || []).filter(x => x.source !== d.source) } : ind));
    isDirtyRef.current = true;
  };
  const adminDoneList = indicators.flatMap(ind => {
    if (!ind.adminDone?.length) return [];
    const live = new Set(parseGaNotes([{ ...ind, includeInTrainerSummary: true }]).items.map(i => i.source));
    return ind.adminDone.map(d => ({ indicator: ind.number, source: d.source, text: d.text, live: live.has(d.source) }));
  });
  const [canvasDirty, setCanvasDirty] = useState(false);
  useEffect(() => {
    if (!observationMeta.id || !isMetadataReady) return;
    if (!isDirtyRef.current && !canvasDirty) return;
    if (saveTimeoutRef.current) window.clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = window.setTimeout(() => {
      console.log("💾 Auto-saving draft...");
      const payload: SavedObservationPayload = {
        id: observationMeta.id,
        teacher_id: rescuedIds.teacher_id || teacher_id,
        grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id,
        meta: {
          ...observationMeta,
          teacher_id: rescuedIds.teacher_id || teacher_id,
          grapeseed_id: rescuedIds.grapeseed_id || grapeseed_id
        },
        indicators,
        performance_rating: indicators[0]?.performance_rating || null,
        status: observationStatus,
        updatedAt: Date.now(),
        scratchpadText,
        adminSummaryVN: adminSummaryVN,
      };
      persistObservation(payload);
      setCanvasDirty(false);
    }, 800);
    return () => {
      if (saveTimeoutRef.current) window.clearTimeout(saveTimeoutRef.current);
    };
  }, [
    observationMeta,
    isMetadataReady,
    canvasDirty,
    rescuedIds,
    indicators,
    observationStatus,
    scratchpadText,
    adminSummaryVN,
    persistObservation,
    teacher_id,
    grapeseed_id
  ]);
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasUnsavedChanges = canvasDirty || saveStatus !== "saved" || syncError !== null;
      if (!hasUnsavedChanges) return;
      e.preventDefault();
      // @ts-ignore
      e.returnValue = "You have unsaved changes. Are you sure you want to leave?";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [canvasDirty, saveStatus, syncError]);
  const handleStrokesChange = (index: number, newStrokes: Stroke[]) => {
    if (isLocked) return;
    updateIndicator(index, { strokes: newStrokes });
    setCanvasDirty(true);
  };
  const mimeTypeRef = useRef<string>("");
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";
      mimeTypeRef.current = mimeType;
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mediaRecorderRef.current = recorder;
      recorder.start(1000);
      setIsRecording(true);
    } catch (err) {
      console.error("Mic error", err);
      alert("Could not access microphone.");
    }
  };
  const stopRecording = async (target: 'indicator' | 'admin') => {
    if (!mediaRecorderRef.current || !isRecording) return;
    const recorder = mediaRecorderRef.current;
    const onStopPromise = new Promise<void>((resolve) => {
      recorder.onstop = () => {
        if (recorder.stream) {
          recorder.stream.getTracks().forEach((track) => track.stop());
        }
        resolve();
      };
    });
    recorder.stop();
    setIsRecording(false);
    setIsTranscribing(true);
    await onStopPromise;
    const blobSize = audioChunksRef.current.reduce((acc, chunk) => acc + chunk.size, 0);
    console.log(`🎙️ Recording finished. Total Size: ${blobSize} bytes`);
    if (blobSize === 0) {
      alert("❌ Microphone recorded silence (0 bytes). Please check your mic permissions.");
      setIsTranscribing(false);
      return;
    }
    const mimeType = mimeTypeRef.current || "audio/webm";
    const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
    try {
      const text = await transcribeWithGroq(audioBlob, mimeType);
      const textToAdd = text?.trim() || "";
      console.log("📝 Transcribed Text:", textToAdd);
      if (!textToAdd) {
        alert("⚠️ Transcription returned empty text. Please try again.");
        return;
      }
      isDirtyRef.current = true;
      if (target === 'indicator') {
        setIndicators(prev => {
          const newInds = [...prev];
          if (!newInds[activeIndex]) return prev;
          const existing = newInds[activeIndex].commentText || "";
          newInds[activeIndex] = {
            ...newInds[activeIndex],
            commentText: existing ? `${existing}\n${textToAdd}` : textToAdd
          };
          return newInds;
        });
      } else {
        setAdminPreview(prev => prev ? {
          ...prev,
          trainerSummary: (prev.trainerSummary || "") + (prev.trainerSummary ? "\n" : "") + textToAdd
        } : prev);
        setAdminSummaryVN(prev => (prev || "") + (prev ? "\n" : "") + textToAdd);
      }
    } catch (err: any) {
      console.error("Transcription Logic Error:", err);
      alert("Error: " + err.message);
    } finally {
      setIsTranscribing(false);
    }
  };
  const handlePolishWithAi = async (targetIndex: number) => {
    if (isAiPolishing) return;
    const currentText = indicators[targetIndex]?.commentText;
    if (!currentText || !currentText.trim()) return;
    const indicatorId = indicators[targetIndex]?.id;
    setIsAiPolishing(true);
    try {
      const polished = await polishTextWithGroq(currentText);
      setIndicators(prev => prev.map((ind, i) => {
        if (i !== targetIndex) return ind;
        const isAlreadyReviewing = ind.aiPendingReview;
        const historyToKeep = isAlreadyReviewing ? ind.originalCommentText : ind.commentText;
        const hasActualChange = polished.trim() !== ind.commentText.trim();
        if (hasActualChange) {
          return {
            ...ind,
            originalCommentText: historyToKeep,
            commentText: polished,
            aiPendingReview: true
          };
        } else {
          return isAlreadyReviewing ? { ...ind, aiPendingReview: false, originalCommentText: null } : ind;
        }
      }));
      isDirtyRef.current = true;
      // 🆕 Background tone/humble-inquiry check — never blocks the textbox render.
      if (indicatorId) {
        rephraseToneWithGroq(polished)
          .then(result => {
            setToneSuggestions(prev => ({ ...prev, [indicatorId]: result }));
          })
          .catch(err => {
            console.warn("Tone rephrase check failed (non-blocking):", err);
          });
      }
    } catch (err: any) {
      console.error("Groq Single Polish failed", err);
      const errorMsg = err?.status === 429
        ? "Groq is busy. Wait a few seconds."
        : "Could not polish text.";
      alert(errorMsg);
    } finally {
      setIsAiPolishing(false);
    }
  };
  const handleConvertHandwritingToText = async () => {
    setOcrError(null);
    if (!active.strokes || active.strokes.length === 0) {
      setOcrError("No handwriting found.");
      return;
    }
    if (isOcrRunning) return;
    setIsOcrRunning(true);
    try {
      console.log("👁️ Step 1: Sending image to Gemini (Vision)...");
      const { text: rawText, confidence } = await runOcrOnStrokes(active.strokes);
      if (!rawText) throw new Error("OCR returned empty text");
      console.log("✅ Step 1 Complete. Raw Text:", rawText);
      const now = Date.now();
      const existingComment = active.commentText.trim();
      const rawCombined = existingComment
        ? `${existingComment}\n\n[OCR]\n${rawText}`
        : `[OCR]\n${rawText}`;
      updateIndicator(activeIndex, {
        commentText: rawCombined,
        ocrUsed: true,
        ocrLastRunAt: now,
        ocrLastConfidence: confidence,
        ocrPendingReview: true,
        aiPendingReview: false
      });
      console.log("📖 Step 3: Expanding abbreviations...");
      const ABBREVIATION_MAP: Record<string, string> = {
        "PCs": "Phonogram cards",
        "PWCs": "Phonogram word cards",
        "TM": "Teaching materials",
        "CM": "Classroom management",
        "(GA)": "(GA)",
      };
      const expand = (t: string) => t.replace(/\b(PCs|PWCs|TM|CM)\b/g, m => ABBREVIATION_MAP[m] || m);
      const expandedText = expand(rawText);
      console.log("✨ Step 4: Sending to Groq (Polish)...");
      try {
        const polishedText = await polishTextWithGroq(expandedText);
        console.log("✅ Step 4 Complete. Polished Text:", polishedText);
        const finalCombined = existingComment
          ? `${existingComment}\n\n[OCR]\n${polishedText}`
          : `[OCR]\n${polishedText}`;
        updateIndicator(activeIndex, {
          commentText: finalCombined,
          aiPendingReview: true
        });
      } catch (polishErr) {
        console.warn("⚠️ Groq Polish failed. Keeping raw text.", polishErr);
      }
    } catch (err) {
      console.error("❌ OCR Pipeline failed", err);
      setOcrError("Could not convert handwriting.");
    } finally {
      setIsOcrRunning(false);
    }
  };
  const handleBulkOcrForMissing = async () => {
    setOcrError(null);
    if (canvasDirty) {
      handleStrokesChange(activeIndex, indicators[activeIndex].strokes);
      setCanvasDirty(false);
    }
    if (isOcrRunning) return;
    const targets = indicators
      .map((ind, index) => ({ ind, index }))
      .filter(({ ind }) => {
        const hasInk = ind.strokes?.some(s => s.points && s.points.length > 0);
        return hasInk && !ind.ocrUsed;
      });
    if (targets.length === 0) {
      setOcrError("No indicators with handwriting needing OCR.");
      return;
    }
    setIsOcrRunning(true);
    try {
      for (const { ind, index } of targets) {
        const hasInk = ind.strokes?.some(s => s.points && s.points.length > 0);
        if (!hasInk || ind.ocrUsed) continue;
        const { text, confidence } = await runOcrOnStrokes(ind.strokes);
        const existing = ind.commentText.trim();
        const combined = existing
          ? `${existing}\n\n[OCR]\n${text}`
          : `[OCR]\n${text}`;
        const now = Date.now();
        updateIndicator(index, {
          commentText: combined,
          ocrUsed: true,
          ocrLastRunAt: now,
          ocrLastConfidence: confidence,
          ocrPendingReview: true,
        });
      }
    } catch (err) {
      console.error("Bulk OCR failed", err);
      setOcrError("Bulk OCR failed. Please try again.");
    } finally {
      setIsOcrRunning(false);
    }
  };
  const toggleFavorite = (index: number) => {
    const target = indicators[index];
    updateIndicator(index, { favorite: !target.favorite });
  };
  const toggleIncludeInTrainerSummary = (index: number) => {
    const target = indicators[index];
    updateIndicator(index, {
      includeInTrainerSummary: !target.includeInTrainerSummary,
    });
  };
  const toggleIncludeInTeacherPrep = (index: number) => {
    updateIndicator(index, { includeInTeacherPrep: !indicators[index].includeInTeacherPrep });
  };
  const handlePrepareNotes = async () => {
    const { items, errors } = parseGaNotes(indicators, "includeInTeacherPrep");
    if (errors.length) return alert(errors.join("\n"));
    if (!items.length) return alert("Chưa tick ô T (teacher) ở mục nào.");
    const unique = items.filter((it, n, all) =>
      all.findIndex(x => x.indicator === it.indicator && x.source === it.source) === n);
    const saved: PrepDraft[] = [];
    const todo: ParsedItem[] = [];
    for (const it of unique) {
      const p = indicators.find(x => x.number === it.indicator)?.prep?.find(e => e.source === it.source);
      if (!p) { todo.push(it); continue; }
      const f = { evidence: p.evidence, impact: p.impact, nextSteps: p.nextSteps };
      saved.push({ ...it, ...f, original: f, teacherText: p.teacherText, questions: [], warnings: [], confirmed: true, saved: true });
    }
    if (!todo.length) { setPrepDrafts(saved); return; }
    setIsPreparing(true);
    try {
      const { items: drafts } = await prepareTeacherNotes(MERGE_SERVER_BASE, todo);
      setPrepDrafts([...saved, ...drafts]);
      rephraseToneBatchWithGroq(drafts.map(d => ({ id: d.id, text: d.teacherText })))
        .then(tone => setPrepDrafts(prev => prev.map(d =>
          tone[d.id]?.changed && tone[d.id].revised ? { ...d, toneRevised: tone[d.id].revised } : d)))
        .catch(e => console.warn("Tone check failed (non-blocking):", e));
    } catch (err) {
      console.error(err);
      alert("Không chuẩn bị được ghi chú.");
    } finally {
      setIsPreparing(false);
    }
  };
  const regeneratePrep = async (d: PrepDraft) => {
    const item = {
      id: d.id, indicator: d.indicator, context: d.context, source: d.source,
      evidence: d.evidence, impact: d.impact, nextSteps: d.nextSteps,
      previous: d.teacherText, feedback: d.feedback || ""
    };
    try {
      const { items } = await prepareTeacherNotes(MERGE_SERVER_BASE, [item]);
      const r = items[0];
      setPrepDrafts(prev => prev.map(x => x.id === d.id ? {
        ...x, evidence: r.evidence, impact: r.impact, nextSteps: r.nextSteps,
        teacherText: r.teacherText, questions: r.questions, warnings: r.warnings,
        feedback: "", toneRevised: undefined, confirmed: false, dirty: true,
      } : x));
      rephraseToneBatchWithGroq([{ id: d.id, text: r.teacherText }])
        .then(tone => setPrepDrafts(prev => prev.map(x =>
          x.id === d.id && tone[d.id]?.changed ? { ...x, toneRevised: tone[d.id].revised } : x)))
        .catch(() => { });
    } catch (err) {
      console.error(err);
      alert("Không viết lại được.");
    }
  };
  const savePrep = (confirmed: PrepDraft[]) => {
    const now = Date.now();
    setIndicators(prev => prev.map(ind => {
      const added: PrepEntry[] = confirmed.filter(d => d.indicator === ind.number).map(d => ({
        source: d.source, evidence: d.evidence, impact: d.impact, nextSteps: d.nextSteps,
        teacherText: d.teacherText.trim(), confirmedAt: now,
      }));
      if (!added.length) return ind;
      const live = currentSources(ind);
      const kept = (ind.prep || []).filter(p => live.includes(p.source) && !added.some(a => a.source === p.source));
      return { ...ind, prep: [...kept, ...added] };
    }));
    isDirtyRef.current = true;
  };
  const updateIndicator = (index: number, patch: any) => {
    isDirtyRef.current = true;
    setIndicators((prev) =>
      prev.map((ind, i) => (i === index ? { ...ind, ...patch } : ind))
    );
  };
  const toggleDescription = (id: string) => {
    setExpandedDesc((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };
  const toggleGood = (index: number) => {
    const target = indicators[index];
    updateIndicator(index, { good: !target.good });
  };
  const toggleGrowth = (index: number) => {
    const target = indicators[index];
    updateIndicator(index, { growth: !target.growth });
  };
  const insertPreComment = (index: number) => {
    const target = indicators[index];
    if (!target.hasPreComment || !target.preComment) return;
    const newText = target.commentText
      ? target.commentText + "\n" + target.preComment
      : target.preComment;
    updateIndicator(index, { commentText: newText });
  };
  const insertDefaultCommentsForGood = () => {
    setIndicators((prev) =>
      prev.map((ind) => {
        const hasTemplate = !!ind.preComment;
        const emptyComment =
          !ind.commentText || ind.commentText.trim().length === 0;
        if (ind.good && hasTemplate && emptyComment) {
          return {
            ...ind,
            commentText: ind.preComment!,
          };
        }
        return ind;
      })
    );
  };
  const renderClickableList = (items: IndicatorState[]) => {
    return items.map((ind, idx) => {
      const globalIndex = indicators.findIndex((x) => x.id === ind.id);
      const isLast = idx === items.length - 1;
      const handleClick = () => {
        if (globalIndex < 0) return;
        setSidebarCollapsed(false);
        window.dispatchEvent(new Event("resize"));
        setActiveIndex(globalIndex);
        const row = document.querySelector(
          `[data-indicator-id="${ind.id}"]`
        ) as HTMLElement | null;
        if (row) {
          row.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      };
      return (
        <span
          key={ind.id}
          className="export-warning-link"
          onClick={handleClick}
        >
          {ind.number}
          {!isLast && ", "}
        </span>
      );
    });
  };
  const handleMarkOcrReviewed = () => {
    updateIndicator(activeIndex, {
      ocrPendingReview: false,
    });
  };
  const handleCommentChange = (index: number, value: string) => {
    if (isLocked) return;
    const ind = indicators[index];
    const hadOcr = ind.ocrUsed;
    const ocrStillExists = value.includes("[OCR]");
    let patch: Partial<IndicatorState> = {
      commentText: value,
      ocrPendingReview: false,
      aiPendingReview: false,
    };
    if (hadOcr && !ocrStillExists) {
      patch = {
        ...patch,
        ocrUsed: false,
        ocrLastRunAt: null,
        ocrLastConfidence: null,
        ocrPendingReview: false,
      };
    }
    const hasGa = (t: string) => /\[[^\[\]]*\|[^\[\]]*\]/.test(t);
    if (hasGa(value) && !hasGa(ind.commentText)) patch.includeInTrainerSummary = true;
    updateIndicator(index, patch);
  };
  const jumpToIndicator = (indicatorNumber: string) => {
    const idx = indicators.findIndex((ind) => ind.number === indicatorNumber);
    if (idx === -1) return;
    if (sidebarCollapsed) {
      setSidebarCollapsed(() => {
        window.dispatchEvent(new Event("resize"));
        return false;
      });
    }
    setActiveIndex(idx);
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(
        `[data-indicator-number="${indicatorNumber}"]`
      );
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  };
  const renderIndicatorLinks = (numbers: string[]) => (
    <>
      {numbers.map((num, i) => (
        <button
          key={num + i}
          type="button"
          className="preview-indicator-link"
          onClick={() => jumpToIndicator(num)}
        >
          {num}
          {i < numbers.length - 1 ? ", " : ""}
        </button>
      ))}
    </>
  );
  return (
    <div className="workspace-root">
      <GlossaryTool />
      <style>{`@keyframes ws-spin { to { transform: rotate(360deg); } }`}</style>
      <div
        className="workspace-top-bar"
        style={{
          zIndex: 100,
          position: 'sticky',
          top: headerVisible ? 'var(--header-height, 60px)' : '0',
          backgroundColor: 'var(--c-surface)',
          borderBottom: '1px solid var(--c-line)',
          transition: 'top 0.2s ease-out',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          alignItems: 'flex-start',
          gap: 12,
        }}
      >
        <div
          className="workspace-top-meta"
          style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}
        >
          <div className="workspace-top-line" style={{ marginBottom: 0 }}>
            <button
              type="button"
              onClick={handleBackToDashboard}
              title="Back to Dashboard"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                background: "transparent",
                border: "none",
                padding: "2px 0",
                color: "var(--c-text-muted)",
                fontSize: 12,
                fontWeight: 500,
                cursor: "pointer",
                lineHeight: 1.2,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "var(--c-text)")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "var(--c-text-muted)")}
            >
              <ArrowLeft size={14} /> Back to Dashboard
            </button>
          </div>
          <div className="workspace-top-line">
            <strong>{teacherName}</strong> • {schoolName} – {campus}
          </div>
          <div className="workspace-top-sub">
            Unit {unit} – Lesson {lesson} • Support type: {supportType}
          </div>
        </div>
        <div className="workspace-btn-group" style={{ flexShrink: 0 }}>
          {(() => {
            const iconBtn = (disabled = false): React.CSSProperties => ({
              width: 34,
              height: 34,
              minWidth: 34,
              padding: 0,
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              background: "transparent",
              border: "none",
              borderRadius: 6,
              color: "var(--c-text-muted)",
              opacity: disabled ? 0.4 : 1,
              cursor: disabled ? "not-allowed" : "pointer",
              transition: "color 0.15s ease, background-color 0.15s ease",
            });
            const hoverIn = (e: React.MouseEvent<HTMLButtonElement>) => {
              if (e.currentTarget.disabled) return;
              e.currentTarget.style.color = "var(--c-text)";
              e.currentTarget.style.backgroundColor = "rgba(148, 163, 184, 0.12)";
            };
            const hoverOut = (e: React.MouseEvent<HTMLButtonElement>) => {
              e.currentTarget.style.color = "var(--c-text-muted)";
              e.currentTarget.style.backgroundColor = "transparent";
            };
            const spinStyle: React.CSSProperties = { animation: "ws-spin 1s linear infinite" };
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    onClick={handleExportObservation}
                    title="Export JSON"
                    aria-label="Export JSON"
                    style={iconBtn()}
                    onMouseEnter={hoverIn}
                    onMouseLeave={hoverOut}
                  >
                    <Download size={18} strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={handleManualSave}
                    disabled={isLocked}
                    title="Save"
                    aria-label="Save"
                    style={iconBtn(isLocked)}
                    onMouseEnter={hoverIn}
                    onMouseLeave={hoverOut}
                  >
                    <Save size={18} strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    onClick={handleBatchPolishClick}
                    disabled={isLocked || isAiPolishing}
                    title={isAiPolishing ? "Polishing..." : "Polish All"}
                    aria-label="Polish All"
                    style={iconBtn(isLocked || isAiPolishing)}
                    onMouseEnter={hoverIn}
                    onMouseLeave={hoverOut}
                  >
                    {isAiPolishing
                      ? <Loader2 size={18} strokeWidth={1.8} style={spinStyle} />
                      : <Sparkles size={18} strokeWidth={1.8} />}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrepareNotes}
                    disabled={isPreparing}
                    title={isPreparing ? "Preparing..." : "Prepare notes"}
                    aria-label="Prepare notes"
                    style={iconBtn(isPreparing)}
                    onMouseEnter={hoverIn}
                    onMouseLeave={hoverOut}
                  >
                    {isPreparing
                      ? <Loader2 size={18} strokeWidth={1.8} style={spinStyle} />
                      : <ClipboardList size={18} strokeWidth={1.8} />}
                  </button>
                  <button
                    type="button"
                    onClick={handleAdminPreview}
                    title="Preview (admin)"
                    aria-label="Preview (admin)"
                    style={iconBtn()}
                    onMouseEnter={hoverIn}
                    onMouseLeave={hoverOut}
                  >
                    <FileSpreadsheet size={18} strokeWidth={1.8} />
                  </button>
                  <button type="button" className="btn" onClick={() => setShowCodes(true)}>@</button>
                  <select
                    className="select"
                    title="Overall Performance Rating"
                    aria-label="Overall Performance Rating"
                    value={indicators[0]?.performance_rating || ""}
                    disabled={isLocked}
                    onChange={(e) => {
                      const val = (e.target.value === "" ? null : e.target.value) as PerformanceRating;
                      setIndicators(prev => prev.map(ind => ({ ...ind, performance_rating: val })));
                      isDirtyRef.current = true;
                    }}
                    style={{
                      height: 32,
                      width: "auto",
                      minWidth: 110,
                      maxWidth: 135,
                      flexShrink: 0,
                      marginLeft: 6,
                      padding: "0 24px 0 10px",
                      fontSize: 12,
                      fontWeight: 600,
                      background: "var(--c-surface-soft)",
                      color: indicators[0]?.performance_rating ? "var(--c-text)" : "var(--c-text)",
                      border: indicators[0]?.performance_rating
                        ? "1px solid var(--c-line)"
                        : "1px solid rgba(245, 158, 11, 0.65)",
                      borderRadius: 8,
                      cursor: isLocked ? "not-allowed" : "pointer",
                    }}
                  >
                    <option value="">Rating *</option>
                    <option value="Developing">Developing</option>
                    <option value="Functioning">Functioning</option>
                    <option value="Thriving">Thriving</option>
                  </select>
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: syncError ? "var(--c-danger)" : "var(--text-muted)",
                    fontWeight: syncError ? "bold" : "normal",
                    textAlign: "right",
                    cursor: syncError && syncError.includes("Storage") ? "pointer" : "default",
                    textDecoration: syncError && syncError.includes("Storage") ? "underline" : "none"
                  }}
                  onClick={() => {
                    if (syncError && syncError.includes("Storage")) {
                      if (window.confirm("Storage is full. Clear all temporary data to fix this? (Your saved data is safe on the server).")) {
                        localStorage.clear();
                        window.location.reload();
                      }
                    }
                  }}
                >
                  {syncError ? (
                    <span>{syncError}</span>
                  ) : lastSavedAt ? (
                    saveStatus === "saved" ? (
                      `Saved ✔ at ${new Date(lastSavedAt).toLocaleTimeString()}`
                    ) : (
                      `Saved locally at ${new Date(lastSavedAt).toLocaleTimeString()} (Pending Sync...)`
                    )
                  ) : (
                    "Auto-save enabled"
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
      <section className="main-layout">
        <div className="workspace-container">
          {showAdminPreview && adminPreview ? (
            <div className="export-preview-panel admin-preview">
              <div className="export-preview-header">
                <div className="flex-grow">
                  <div className="export-preview-title">
                    Admin export preview
                  </div>
                  <div className="export-preview-sub">
                    {adminPreview.schoolName} • {adminPreview.teacherName}
                    {adminPreview.fileDate
                      ? ` • ${adminPreview.fileDate}`
                      : null}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  {/* 🟢 NEW BUTTON: Runs the AI on demand */}
                  <button
                    type="button"
                    className={`btn ${isRecording ? 'pulse-red' : ''}`}
                    onClick={() => isRecording ? stopRecording('admin') : startRecording()}
                    disabled={isTranscribing || isGeneratingSummary}
                    style={{
                      background: isRecording ? "var(--c-danger)" : "transparent",
                      border: "1px solid var(--c-perf-developing)",
                      color: isRecording ? "white" : "var(--c-perf-developing)"
                    }}
                  >
                    {isTranscribing ? "⌛ Transcribing..." : isRecording ? "🛑 Stop Recording" : "🎤 Record Summary"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={handleGenerateAiSummary}
                    disabled={isGeneratingSummary}
                    style={{
                      background: "linear-gradient(135deg, var(--c-perf-developing), var(--c-perf-developing))",
                      color: "white",
                      border: "none"
                    }}
                  >
                    {isGeneratingSummary ? "Generating..." : "✨ Generate AI Summary"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleAdminReviewSave}
                    style={{ backgroundColor: 'var(--color-primary)' }}
                  >
                    Save Translated Summary
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowAdminPreview(false)}
                  >
                    Close
                  </button>
                </div>
              </div>
              <GaClarify
                items={clarifyItems}
                busy={isGeneratingSummary}
                onChange={setClarifyItems}
                onConfirm={writeConfirmed}
                onSkip={() => writeConfirmed(clarifyItems.map(c => ({ ...c, ...c.original })))}
              />
              <GaReview
                cards={gaCards}
                done={adminDoneList}
                onChange={setGaCards}
                onAdd={addToReport}
                onAddAll={() => gaCards.filter(c => c.text.trim()).forEach(addToReport)}
                onUndo={undoReport}
                onRegenerate={regenerateCard}
              />
              {/* 🟢 NEW: Side-by-side flex container */}
              <div style={{ display: "flex", gap: "16px", marginBottom: 16 }}>
                {/* LEFT SIDE: Read-Only Reference Data */}
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    padding: 10,
                    borderRadius: 10,
                    border: "1px solid rgba(148, 163, 184, 0.35)",
                    background: "var(--c-surface-soft)",
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Flagged Feedback Reference
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 6 }}>
                    Read-only text from indicators marked for the Admin report.
                  </div>
                  <textarea
                    readOnly
                    value={indicators
                      .filter(ind => ind.includeInTrainerSummary)
                      .map(ind => `[${ind.number}] ${ind.title}\n${ind.commentText.trim()}`)
                      .join("\n\n")}
                    style={{
                      width: "100%",
                      resize: "none",
                      borderRadius: 8,
                      border: "1px solid var(--c-line)",
                      background: "var(--c-surface)",
                      color: "var(--c-text-muted)",
                      padding: 8,
                      fontSize: 12,
                      lineHeight: 1.4,
                      flexGrow: 1,
                      minHeight: "300px"
                    }}
                  />
                </div>
                {/* RIGHT SIDE: Editable Trainer Summary */}
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    padding: 10,
                    borderRadius: 10,
                    border: "1px solid rgba(148, 163, 184, 0.35)",
                    background: "var(--c-surface-soft)",
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                    Trainer summary (Admin sheet – merged cell E5–E18)
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 6 }}>
                    Built automatically from indicators you checked as <em>Trainer summary</em>. You can edit / translate it here before exporting.
                  </div>
                  <textarea
                    value={adminPreview.trainerSummary ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAdminPreview((prev) =>
                        prev ? { ...prev, trainerSummary: value } : prev
                      );
                    }}
                    style={{
                      width: "100%",
                      resize: "vertical",
                      borderRadius: 8,
                      border: "1px solid var(--c-line)",
                      background: "var(--c-surface)",
                      color: "var(--text)",
                      padding: 8,
                      fontSize: 12,
                      lineHeight: 1.4,
                      flexGrow: 1,
                      minHeight: "300px"
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <div className="pc-scroll-feed" style={{ overflowY: 'auto', padding: '20px', height: '100%' }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                  {/* Left side: List of indicators currently needing review (clickable, no trailing commas) */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    {indicators.filter(ind => ind.aiPendingReview).length > 0 && (
                      <>
                        <span style={{ fontSize: 12, color: "var(--c-brand)", fontWeight: 600, whiteSpace: "nowrap" }}>
                          ✨ Polished:
                        </span>
                        {indicators
                          .filter(ind => ind.aiPendingReview)
                          .map((item, idx) => (
                            <React.Fragment key={item.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  const globalIndex = indicators.findIndex(ind => ind.id === item.id);
                                  if (globalIndex === -1) return;
                                  scrollToIndicatorRef.current = item.id;
                                  setActiveIndex(globalIndex);
                                  setOpenRowIds(prev => {
                                    const next = new Set(prev);
                                    next.add(item.id);
                                    return next;
                                  });
                                  setActiveRowId(item.id);
                                }}
                                style={{
                                  background: "rgba(167, 139, 250, 0.15)",
                                  border: "1px solid rgba(167, 139, 250, 0.4)",
                                  color: "var(--c-brand)",
                                  borderRadius: "4px",
                                  padding: "2px 8px",
                                  fontSize: 12,
                                  cursor: "pointer",
                                  fontWeight: 500,
                                }}
                              >
                                {item.number}
                              </button>
                              {idx < indicators.filter(ind => ind.aiPendingReview).length - 1 && ' '}
                            </React.Fragment>
                          ))}
                      </>
                    )}
                  </div>
                  {/* Right side: Action buttons */}
                  <div style={{ display: "flex", gap: 8 }}>
                    {indicators.filter(ind => ind.aiPendingReview).length > 2 && (
                      <>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            isDirtyRef.current = true;
                            setIndicators(prev => prev.map(ind =>
                              ind.aiPendingReview ? { ...ind, aiPendingReview: false, originalCommentText: null } : ind
                            ));
                          }}
                          style={{
                            background: "rgba(34, 197, 94, 0.1)",
                            border: "1px solid rgba(34, 197, 94, 0.4)",
                            color: "var(--c-success)",
                            fontSize: 12,
                            padding: "4px 12px"
                          }}
                        >
                          ✅ Approve All
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            isDirtyRef.current = true;
                            setIndicators(prev => prev.map(ind => {
                              if (!ind.aiPendingReview) return ind;
                              if (ind.originalCommentText != null) {
                                return {
                                  ...ind,
                                  commentText: ind.originalCommentText,
                                  aiPendingReview: false,
                                  originalCommentText: null
                                };
                              }
                              return { ...ind, aiPendingReview: false };
                            }));
                          }}
                          style={{
                            background: "rgba(239, 68, 68, 0.1)",
                            border: "1px solid rgba(239, 68, 68, 0.4)",
                            color: "var(--c-danger)",
                            fontSize: 12,
                            padding: "4px 12px"
                          }}
                        >
                          ↩️ Reject All
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn"
                      onClick={handleToggleAll}
                      style={{ background: "var(--c-surface-soft)", border: "1px solid var(--c-line)", color: "var(--c-text-muted)", fontSize: 12 }}
                    >
                      {openRowIds.size === indicators.length ? "▲ Collapse All Rows" : "▼ Expand All Rows"}
                    </button>
                  </div>
                </div>
                <SortableContext items={indicators.map(i => i.id)} strategy={verticalListSortingStrategy}>
                  {indicators
                    .slice()
                    .sort((a, b) => ((a as any).sortOrder || 0) - ((b as any).sortOrder || 0))
                    .map((ind, sortedIdx) => {
                      const globalIndex = indicators.findIndex(x => x.id === ind.id);
                      if (filterMode === "good" && !ind.good) return null;
                      if (filterMode === "growth" && !ind.growth) return null;
                      if (filterMode === "favorites" && !ind.favorite) return null;
                      return (
                        <IndicatorRow
                          key={ind.id}
                          ind={ind}
                          idx={globalIndex}
                          activeRowId={activeRowId}
                          openRowIds={openRowIds}
                          pinnedRowIds={pinnedRowIds}
                          activeIndex={activeIndex}
                          isAiPolishing={isAiPolishing}
                          isRecording={isRecording}
                          isTranscribing={isTranscribing}
                          setActiveIndex={setActiveIndex}
                          handleRowToggle={handleRowToggle}
                          setActiveRowId={setActiveRowId}
                          togglePin={togglePin}
                          insertPreComment={insertPreComment}
                          toggleGood={toggleGood}
                          toggleGrowth={toggleGrowth}
                          toggleIncludeInTrainerSummary={toggleIncludeInTrainerSummary}
                          toggleIncludeInTeacherPrep={toggleIncludeInTeacherPrep}
                          handlePolishWithAi={handlePolishWithAi}
                          startRecording={startRecording}
                          stopRecording={stopRecording}
                          handleCommentChange={handleCommentChange}
                          handleSendToTop={handleSendToTop}
                          updateIndicator={updateIndicator}
                          toneSuggestion={toneSuggestions[ind.id]}
                          onOpenToneSuggestion={(id, i) => setToneModalTarget({ id, index: i })}
                        />
                      );
                    })}
                </SortableContext>
              </div>
            </DndContext>
          )}
        </div>
      </section>
      {showCodes && <NextStepsManager onClose={() => setShowCodes(false)} />}
      {prepDrafts.length > 0 && (
        <PrepPanel
          drafts={prepDrafts}
          onChange={setPrepDrafts}
          onSave={(confirmed) => { savePrep(confirmed); setPrepDrafts([]); }}
          onClose={() => setPrepDrafts([])}
          onRegenerate={regeneratePrep}
        />
      )}
      {showScratchpad && (
        <div className="scratchpad-backdrop theme-modal">
          <div className="scratchpad-modal">
            <div className="scratchpad-header">
              <div>
                <div className="scratchpad-title">Scratchpad</div>
                <div className="scratchpad-sub">
                  Free notes – not exported, just for you.
                </div>
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => setShowScratchpad(false)}
              >
                Close
              </button>
            </div>
            <textarea
              value={scratchpadText}
              onChange={(e) => { isDirtyRef.current = true; setScratchpadText(e.target.value); }}
              rows={10}
              style={{
                width: "100%",
                resize: "vertical",
                borderRadius: 10,
                border: "1px solid var(--c-line)",
                background: "var(--c-surface)",
                color: "var(--text)",
                padding: 10,
                fontSize: 13,
              }}
            />
          </div>
        </div>
      )}
      {showBatchModal && (
        <div className="scratchpad-backdrop theme-modal">
          <div className="scratchpad-modal" style={{ maxWidth: 500, display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
            <div className="scratchpad-header">
              <div>
                <div className="scratchpad-title">Batch AI Polish</div>
                <div className="scratchpad-sub">
                  Found {batchCandidates.length} items to polish.
                </div>
              </div>
            </div>
            <div style={{ padding: 16, overflowY: "auto", flexGrow: 1 }}>
              <p style={{ fontSize: 13, marginBottom: 12, color: "var(--text-muted)" }}>
                The following indicators will be processed by Gemini AI to improve grammar and tone:
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {batchCandidates.map(c => (
                  <div key={c.id} style={{
                    background: "var(--c-surface-soft)",
                    padding: "4px 8px",
                    borderRadius: 4,
                    fontSize: 12,
                    border: "1px solid var(--c-line)"
                  }}>
                    <strong>{c.number}</strong>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 20, fontSize: 12, color: "var(--c-text-muted)", fontStyle: "italic" }}>
                Note: Only indicators with unpolished text are listed here. Empty or already polished items are skipped.
              </div>
            </div>
            <div style={{
              padding: 16,
              borderTop: "1px solid var(--c-line)",
              display: "flex",
              justifyContent: "flex-end",
              gap: 8
            }}>
              <button
                type="button"
                className="btn"
                onClick={() => setShowBatchModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                onClick={executeBatchPolish}
                style={{
                  background: "var(--c-brand)",
                  color: "white",
                  border: "none"
                }}
              >
                ✨ Polish {batchCandidates.length} Items
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Batch Polish Result Modal */}
      {showBatchResultModal && batchResult && (
        <div className="scratchpad-backdrop theme-modal">
          <div className="scratchpad-modal" style={{ maxWidth: 520, display: "flex", flexDirection: "column", maxHeight: "90vh" }}>
            <div className="scratchpad-header">
              <div>
                <div className="scratchpad-title">✨ Batch Polish Results</div>
                <div className="scratchpad-sub">
                  {batchResult.changed.length} indicator(s) polished • {batchResult.unchanged.length} unchanged
                </div>
              </div>
            </div>
            <div style={{ padding: 16, overflowY: "auto", flexGrow: 1 }}>
              {batchResult.changed.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--c-success)", marginBottom: 8 }}>
                    ✅ Polished & Review Needed
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {batchResult.changed.map(c => (
                      <div key={c.id} style={{
                        background: "rgba(34, 197, 94, 0.1)",
                        border: "1px solid rgba(34, 197, 94, 0.3)",
                        padding: "4px 8px",
                        borderRadius: 4,
                        fontSize: 12,
                        color: "var(--c-text)"
                      }}>
                        <strong>{c.number}</strong> – {c.title}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {batchResult.unchanged.length > 0 && (
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--c-text-muted)", marginBottom: 8 }}>
                    ℹ️ Already Polished / No Changes
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {batchResult.unchanged.map(c => (
                      <div key={c.id} style={{
                        background: "rgba(148, 163, 184, 0.1)",
                        border: "1px solid rgba(148, 163, 184, 0.2)",
                        padding: "4px 8px",
                        borderRadius: 4,
                        fontSize: 12,
                        color: "var(--c-text)"
                      }}>
                        <strong>{c.number}</strong> – {c.title}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {batchResult.changed.length === 0 && batchResult.unchanged.length === 0 && (
                <p style={{ fontSize: 13, color: "var(--text-muted)" }}>No indicators were processed.</p>
              )}
            </div>
            <div style={{
              padding: 16,
              borderTop: "1px solid var(--c-line)",
              display: "flex",
              justifyContent: "flex-end",
              gap: 8
            }}>
              <button
                type="button"
                className="btn"
                onClick={() => setShowBatchResultModal(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Backup prompt modal */}
      {showBackupModal && (
        <div className="scratchpad-backdrop theme-modal">
          <div className="scratchpad-modal" style={{ maxWidth: 500 }}>
            <div className="scratchpad-header">
              <div>
                <div className="scratchpad-title">Backup this observation?</div>
                <div className="scratchpad-sub">
                  You can download a JSON backup of this observation before leaving.
                </div>
              </div>
            </div>
            <div style={{ padding: 16 }}>
              <p style={{ fontSize: 13, marginBottom: 12, color: "var(--text-muted)" }}>
                This backup contains all your notes, ratings, and handwriting for:
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, maxHeight: 200, overflowY: "auto", padding: "4px 0" }}>
                {indicators.map(ind => (
                  <div key={ind.id} style={{
                    background: "var(--c-surface-soft)",
                    padding: "4px 8px",
                    borderRadius: 4,
                    fontSize: 12,
                    border: "1px solid var(--c-line)"
                  }}>
                    <strong>{ind.number}</strong> – {ind.title}
                  </div>
                ))}
              </div>
            </div>
            <div style={{
              padding: 16,
              borderTop: "1px solid var(--c-line)",
              display: "flex",
              justifyContent: "flex-end",
              gap: 8
            }}>
              <button
                type="button"
                className="btn"
                onClick={() => setShowBackupModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setShowBackupModal(false);
                  onBack();
                }}
              >
                Just Go Back
              </button>
              <button
                type="button"
                className="btn"
                style={{
                  background: "var(--accent)",
                  color: "white",
                  border: "none"
                }}
                onClick={() => {
                  handleExportObservation();
                  setShowBackupModal(false);
                  onBack();
                }}
              >
                Download Backup & Go Back
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 🆕 Tone / Humble-Inquiry Suggestion Review Modal */}
      {toneModalTarget && (() => {
        const targetIndicator = indicators.find(ind => ind.id === toneModalTarget.id);
        const suggestion = toneSuggestions[toneModalTarget.id];
        if (!targetIndicator || !suggestion?.revised) return null;
        return (
          <div className="scratchpad-backdrop theme-modal">
            <div className="scratchpad-modal" style={{ maxWidth: 560, display: "flex", flexDirection: "column", maxHeight: "85vh" }}>
              <div className="scratchpad-header">
                <div>
                  <div className="scratchpad-title">💬 Tone Suggestion</div>
                  <div className="scratchpad-sub">
                    {targetIndicator.number} — {targetIndicator.title}
                  </div>
                </div>
              </div>
              <div style={{ padding: 16, overflowY: "auto", flexGrow: 1 }}>
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--c-text-muted)", marginBottom: 6 }}>
                    Current
                  </div>
                  <div style={{
                    whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.5, color: "var(--c-text)",
                    background: "var(--c-surface-soft)", border: "1px solid var(--c-line)", borderRadius: 8, padding: 10
                  }}>
                    {targetIndicator.commentText}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--c-brand)", marginBottom: 6 }}>
                    Suggested (less leading / softer tone)
                  </div>
                  <div style={{
                    whiteSpace: "pre-wrap", fontSize: 13, lineHeight: 1.5, color: "var(--c-text)",
                    background: "var(--c-surface-soft)", border: "1px solid rgba(56, 189, 248, 0.5)", borderRadius: 8, padding: 10
                  }}>
                    {suggestion.revised}
                  </div>
                </div>
              </div>
              <div style={{
                padding: 16,
                borderTop: "1px solid var(--c-line)",
                display: "flex",
                justifyContent: "flex-end",
                gap: 8
              }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setToneSuggestions(prev => {
                      const next = { ...prev };
                      delete next[toneModalTarget.id];
                      return next;
                    });
                    setToneModalTarget(null);
                  }}
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ background: "var(--c-brand)", color: "white", border: "none" }}
                  onClick={() => {
                    updateIndicator(toneModalTarget.index, { commentText: suggestion.revised });
                    setToneSuggestions(prev => {
                      const next = { ...prev };
                      delete next[toneModalTarget.id];
                      return next;
                    });
                    setToneModalTarget(null);
                  }}
                >
                  ✅ Use this version
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
const pillStyle = (color: string) => ({
  fontSize: '10px',
  fontWeight: 700,
  textTransform: 'uppercase' as const,
  padding: '2px 6px',
  borderRadius: '4px',
  background: `color-mix(in srgb, ${color} 13%, transparent)`,
  color: color,
  border: `1px solid color-mix(in srgb, ${color} 27%, transparent)`,
  letterSpacing: '0.5px'
});
const quickMarkStyle = (active: boolean, color: string) => ({
  width: 28, height: 28, borderRadius: "50%",
  border: active ? "none" : "1px solid var(--c-line)",
  background: active ? color : "transparent",
  color: active ? "white" : "var(--c-text-muted)",
  fontSize: 12, cursor: "pointer",
  transition: "all 0.1s",
  display: "flex",
  alignItems: "center",
  justifyContent: "center"
});
interface IndicatorRowProps {
  ind: IndicatorState;
  idx: number;
  isSidebar?: boolean;
  activeRowId: string | null;
  openRowIds: Set<string>;
  pinnedRowIds: Set<string>;
  activeIndex: number;
  isAiPolishing: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
  setActiveIndex: (idx: number) => void;
  handleRowToggle: (id: string) => void;
  setActiveRowId: (id: string) => void;
  togglePin: (e: React.MouseEvent, id: string) => void;
  insertPreComment: (idx: number) => void;
  toggleGood: (idx: number) => void;
  toggleGrowth: (idx: number) => void;
  toggleIncludeInTeacherPrep: (idx: number) => void;
  toggleIncludeInTrainerSummary: (idx: number) => void;
  handlePolishWithAi: (targetIndex: number) => void;
  startRecording: () => void;
  stopRecording: (target: 'indicator' | 'admin') => void;
  handleCommentChange: (idx: number, val: string) => void;
  handleSendToTop: (id: string) => void;
  updateIndicator: (index: number, patch: any) => void;
  toneSuggestion?: { changed: boolean; revised?: string };
  onOpenToneSuggestion: (id: string, idx: number) => void;
}
const IndicatorRow = React.memo(({
  ind, idx, isSidebar = false, activeRowId, openRowIds, pinnedRowIds,
  activeIndex, isAiPolishing, isRecording, isTranscribing,
  setActiveIndex, handleRowToggle, setActiveRowId, togglePin,
  insertPreComment, toggleGood, toggleGrowth, toggleIncludeInTrainerSummary,
  handlePolishWithAi, startRecording, stopRecording, handleCommentChange, handleSendToTop, updateIndicator, toggleIncludeInTeacherPrep,
  toneSuggestion, onOpenToneSuggestion
}: IndicatorRowProps) => {
  const isExpanded =
    openRowIds.has(ind.id) ||
    activeRowId === ind.id ||
    pinnedRowIds.has(ind.id);
  const isPinned = pinnedRowIds.has(ind.id);
  const hasInk = ind.strokes?.some(s => s.points && s.points.length > 0);
  const hasText = ind.commentText?.trim().length > 0;
  const [isHovered, setIsHovered] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isMissingComment = (ind.good || ind.growth) && !hasText;
  const needsReview = !!(ind.ocrPendingReview || ind.aiPendingReview);
  const prepState = prepStatus(ind);
  const convertInk = !!(hasInk && !ind.ocrUsed);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: ind.id });
  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 100 : 1,
    opacity: isDragging ? 0.5 : 1,
  };
  useEffect(() => {
    if (isExpanded && !isSidebar && textareaRef.current) {
      textareaRef.current.focus({ preventScroll: true });
    }
  }, [isExpanded, isSidebar]);
  const handleClick = () => {
    setActiveIndex(idx);
    handleRowToggle(ind.id);
  };
  return (
    <div
      ref={setNodeRef}
      key={ind.id}
      data-indicator-id={ind.id}
      className={`pc-row ${isExpanded ? "active" : ""}`}
      onClick={handleClick}
      onDoubleClick={(e) => {
        e.stopPropagation();
        togglePin(e, ind.id);
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        ...style, /* 🟢 FIXED: Inject DND transforms here */
        background: isExpanded ? "var(--c-surface)" : isHovered ? "var(--c-surface-soft)" : "var(--bg-card)",
        border: isExpanded ? "1px solid var(--accent)" : "1px solid var(--c-line)",
        padding: '12px 16px',
        borderRadius: '10px',
        marginBottom: '8px',
        transition: isDragging ? "none" : "all 0.2s ease", /* Prevent transition stutter while dragging */
        cursor: "pointer",
        boxShadow: isExpanded ? "0 4px 12px rgba(0,0,0,0.3)" : isDragging ? "0 10px 20px rgba(0,0,0,0.5)" : "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {/* 🟢 FIXED: The Draggable Grip Handle */}
          <div
            {...attributes}
            {...listeners}
            onClick={(e) => e.stopPropagation()}
            style={{ cursor: isDragging ? 'grabbing' : 'grab', padding: '4px', touchAction: 'none', display: 'flex', alignItems: 'center' }}
          >
            <svg width="12" height="18" viewBox="0 0 12 18" fill={isHovered ? "var(--c-brand)" : "var(--c-text-muted)"}>
              <circle cx="2" cy="2" r="1.5" /><circle cx="2" cy="8" r="1.5" /><circle cx="2" cy="14" r="1.5" />
              <circle cx="8" cy="2" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="8" cy="14" r="1.5" />
            </svg>
          </div>
          <div style={{ width: 4, height: 24, borderRadius: 2, background: ind.good ? "var(--c-success)" : ind.growth ? "var(--c-danger)" : "var(--c-line)" }} />
          <span style={{ fontWeight: 700, color: "var(--c-text-muted)", fontSize: 13 }}>{ind.number}</span>
          <span style={{ fontWeight: 600, color: "var(--c-text)", fontSize: 14 }}>{ind.title}</span>
          <div style={{ display: "flex", gap: 6, marginLeft: 8 }}>
            {!isExpanded && (
              <>
                {hasInk && <span style={pillStyle("var(--c-brand)")}>Ink</span>}
                {hasText && <span style={pillStyle("var(--c-brand)")}>Text</span>}
                {ind.ocrUsed && <span style={pillStyle("var(--c-perf-developing)")}>OCR</span>}
              </>
            )}
            {!isSidebar && (
              <>
                {isMissingComment && <span style={pillStyle("var(--c-danger)")}>Missing Comment</span>}
                {needsReview && <span style={pillStyle("var(--c-perf-developing)")}>Needs Review</span>}
                {convertInk && <span style={pillStyle("var(--c-brand)")}>Convert Ink</span>}
                {prepState === "stale" && <span style={pillStyle("var(--c-brand)")}>Prep needed</span>}
                {prepState === "ok" && <span style={pillStyle("var(--c-success)")}>Prep ✓</span>}
              </>
            )}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {ind.hasPreComment && (
            <button type="button" onClick={(e) => { e.stopPropagation(); insertPreComment(idx); }}
              style={{ background: "none", border: "none", fontSize: 16, cursor: "pointer", opacity: 0.6 }}>💬</button>
          )}
          <button type="button" onClick={(e) => { e.stopPropagation(); toggleGood(idx); }} style={quickMarkStyle(ind.good, "var(--c-success)")}>✓</button>
          <button type="button" onClick={(e) => { e.stopPropagation(); toggleGrowth(idx); }} style={quickMarkStyle(ind.growth, "var(--c-danger)")}>✕</button>
          {/* 📌 Pin Button (Lucide) */}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); togglePin(e, ind.id); }}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: isPinned ? "var(--c-danger)" : "var(--c-text-muted)",
              opacity: isPinned ? 1 : 0.5,
              transition: "all 0.2s",
              display: "flex",
              alignItems: "center",
              padding: 4
            }}
            onMouseEnter={(e) => { if (!isPinned) e.currentTarget.style.opacity = "1"; }}
            onMouseLeave={(e) => { if (!isPinned) e.currentTarget.style.opacity = "0.5"; }}
            title={isPinned ? "Unpin row" : "Pin row"}
          >
            {/* Fills the pin icon and thickens the lines when active */}
            <Pin size={16} fill={isPinned ? "currentColor" : "none"} strokeWidth={isPinned ? 2 : 1.5} />
          </button>
          {/* ⬆️ Send to Top Button (Lucide) */}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleSendToTop(ind.id); }}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "var(--c-text-muted)",
              opacity: 0.5,
              transition: "all 0.2s",
              display: "flex",
              alignItems: "center",
              padding: 4
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = "1";
              e.currentTarget.style.color = "var(--c-brand)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = "0.5";
              e.currentTarget.style.color = "var(--c-text-muted)";
            }}
            title="Send to Top"
          >
            <ArrowUpToLine size={16} strokeWidth={2} />
          </button>
          <label onClick={(e) => e.stopPropagation()} title="Include in admin report"
            style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10, color: "var(--c-text-muted)", marginLeft: 4, cursor: "pointer" }}>
            <input type="checkbox" checked={!!ind.includeInTrainerSummary}
              onChange={() => toggleIncludeInTrainerSummary(idx)} style={{ accentColor: "var(--accent)" }} /> A
          </label>
          <label onClick={(e) => e.stopPropagation()} title="Include in teacher notes"
            style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10, color: "var(--c-text-muted)", cursor: "pointer" }}>
            <input type="checkbox" checked={!!ind.includeInTeacherPrep}
              onChange={() => toggleIncludeInTeacherPrep(idx)} style={{ accentColor: "var(--c-brand)" }} /> T
          </label>
        </div>
      </div>
      {
        isExpanded && (
          <div style={{ marginTop: 16, borderTop: "1px solid var(--c-line)", paddingTop: 16 }}>
            <p style={{ fontSize: 13, color: "var(--c-text)", marginBottom: isSidebar ? 0 : 12 }}>{ind.description}</p>
            {!isSidebar && (
              <>
                {/* 🟢 NEW: Track Changes (Diff) View for PC Mode */}
                {ind.aiPendingReview && (ind.originalCommentText || ind.originalCommentText === "") && (
                  <div style={{
                    padding: "12px", background: "var(--c-surface)", border: "1px solid rgba(168, 85, 247, 0.5)",
                    borderRadius: "8px", fontSize: "13px", marginBottom: "8px",
                    whiteSpace: "pre-wrap", lineHeight: "1.5", color: "var(--c-text)"
                  }}>
                    <div style={{ fontSize: "10px", fontWeight: "bold", textTransform: "uppercase", marginBottom: "6px", color: "var(--c-brand)" }}>Track Changes (AI Edits):</div>
                    {getDiff((ind as IndicatorState & { originalCommentText?: string }).originalCommentText, ind.commentText).map((part, index) => {
                      if (part.type === 'add') {
                        return <span key={index} style={{ background: 'rgba(34, 197, 94, 0.2)', color: 'var(--c-success)', fontWeight: 600, padding: '0 2px', borderRadius: '2px' }}>{part.value}</span>;
                      } else if (part.type === 'remove') {
                        return <span key={index} style={{ background: 'rgba(239, 68, 68, 0.2)', color: 'var(--c-danger)', textDecoration: 'line-through', padding: '0 2px', borderRadius: '2px' }}>{part.value}</span>;
                      }
                      return <span key={index}>{part.value}</span>;
                    })}
                  </div>
                )}
                {ind.aiPendingReview && (
                  <div style={{
                    display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12,
                    background: "rgba(168, 85, 247, 0.1)", padding: "8px 12px", borderRadius: "8px", border: "1px solid rgba(168, 85, 247, 0.3)"
                  }}>
                    <span style={{ fontSize: 12, color: "var(--c-brand)", fontWeight: 600 }}>✨ AI polished this text. Please review.</span>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button type="button" className="btn" style={{ padding: "4px 12px", fontSize: 11, background: "rgba(239, 68, 68, 0.1)", color: "var(--c-danger)", border: "1px solid rgba(239, 68, 68, 0.4)" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          updateIndicator(idx, {
                            commentText: ind.originalCommentText || ind.commentText,
                            aiPendingReview: false,
                            originalCommentText: null
                          });
                        }}>
                        ↩️ Revert
                      </button>
                      <button type="button" className="btn" style={{ padding: "4px 12px", fontSize: 11, background: "var(--c-success)", color: "white", border: "none" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          updateIndicator(idx, {
                            aiPendingReview: false,
                            originalCommentText: null
                          });
                        }}>
                        ✅ Accept
                      </button>
                    </div>
                  </div>
                )}
                {/* End of AI Polish UI */}
                {/* End of AI Polish UI */}
                <div style={{ display: "flex", gap: 8, marginBottom: 12, alignItems: "center" }}>
                  <button type="button" className="btn" title="Thêm điểm cần cải thiện"
                    onClick={(e) => {
                      e.stopPropagation();
                      const el = textareaRef.current;
                      if (!el) return;
                      const v = ind.commentText;
                      const start = el.selectionStart, end = el.selectionEnd;
                      const picked = v.slice(start, end).trim();
                      const lineStart = v.slice(0, start).lastIndexOf("\n") + 1;
                      const next = picked
                        ? v.slice(0, lineStart) +
                        (/\(GA\)/.test(v.slice(lineStart).split("\n")[0]) ? "" : "(GA) ") +
                        v.slice(lineStart, start) + `[${picked} |  | ]` + v.slice(end)
                        : `${v}${v ? "\n" : ""}(GA) [ |  | ]`;
                      handleCommentChange(idx, next);
                    }}>
                    [ | | ]
                  </button>
                  <button type="button" className="btn" onClick={(e) => { e.stopPropagation(); setActiveIndex(idx); handlePolishWithAi(idx); }} disabled={isAiPolishing || ind.commentText.length < 5}>
                    {isAiPolishing ? "✨..." : "✨ AI Polish"}
                  </button>
                  {/* 🆕 "i" icon: a gentler/less-leading version is ready for review */}
                  {toneSuggestion?.changed && (
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); onOpenToneSuggestion(ind.id, idx); }}
                      title="A gentler/less-leading version is available for review"
                      style={{
                        width: 22, height: 22, minWidth: 22, borderRadius: "50%",
                        border: "1px solid var(--c-brand)", background: "rgba(56, 189, 248, 0.15)",
                        color: "var(--c-brand)", fontSize: 12, fontWeight: 700, fontStyle: "italic",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        cursor: "pointer", padding: 0
                      }}
                    >
                      i
                    </button>
                  )}
                  <button type="button" className="btn" onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex(idx);
                    isRecording ? stopRecording('indicator') : startRecording();
                  }}
                    style={{
                      background: (isRecording && activeIndex === idx) ? "var(--c-danger)" : "transparent",
                      border: "1px solid var(--accent)",
                      color: (isRecording && activeIndex === idx) ? "white" : "var(--accent)",
                      padding: "4px 12px", fontSize: 12, borderRadius: 20
                    }}
                  >
                    {isTranscribing && activeIndex === idx ? "⌛..." : (isRecording && activeIndex === idx) ? "🛑 Stop" : "🎤 Rec"}
                  </button>
                </div>
                <NextStepTextarea
                  ref={textareaRef}
                  value={ind.commentText}
                  indicator={ind.number}
                  onChange={(v) => handleCommentChange(idx, v)}
                  style={{
                    width: "100%", minHeight: 120, background: "var(--c-surface)", color: "var(--c-text)", padding: 12, borderRadius: 8,
                    border: isMissingComment ? "1px solid var(--c-danger)" : needsReview ? "1px solid var(--c-perf-developing)" : "1px solid var(--c-line)"
                  }}
                  placeholder="Type your observations here..."
                />
              </>
            )}
          </div>
        )
      }
    </div >
  );
});