// ============================================================
// VAULT - app.js  v2
// + Selecao em lote   + Subpastas   + Favoritos   + Botao config
// ============================================================

import { installAppearance, preferredScrollBehavior } from "./modules/appearance.js";
import {
  openLocalStore,
  collection,
  addDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  setDoc,
  configureDriveSync,
  syncAccount,
  getSyncSummary,
  allRecords,
  updateCatalogBatch,
  restoreCatalogRecords,
  reserveTransfer,
  clearTransfer,
  completeAccountMove,
  compactDriveIndexes,
} from "./modules/local-store.js";
import { createHall } from "./modules/hall.js";
import { planFolderLinks } from "./modules/linked-folders.js";
import { mountVirtualCatalog } from "./modules/virtual-catalog.js";
import { artworkRatio, mountJustifiedGallery } from "./modules/justified-gallery.js";
import { artistAppearance, artistLayout, folderTemplate } from "./modules/folder-templates.js";
import {
  readThumbnailCache,
  saveThumbnail,
  removeThumbnails,
} from "./modules/thumbnail-cache.js";
import {
  SCHEMA_VERSION,
  getFileType,
  normalizeFile,
  normalizeFolder,
  normalizeSettings,
  scopeSettings,
  folderAccounts,
  pinFor,
  chooseUploadAccount,
  planUploadAccounts,
  migrateBackup,
} from "./modules/hall-model.js";
import { icon, hydrateIcons } from "./modules/icons.js";
import { handleMenuKeys, installInterface } from "./modules/interface.js";
import { registerPwa } from "./modules/pwa.js";
import { installPrivacy } from "./modules/privacy.js";
import { installPrivateVault } from "./modules/vault-interface.js";
import {
  createLibraryTabs,
  libraryTabShortcut,
  PAGE_SIZE,
  ROOT_ID,
  TAB_SESSION_KEY,
} from "./modules/library-tabs.js";
import { installLibraryTabBar } from "./modules/library-tab-bar.js";
import { installLibraryPanes } from "./modules/library-panes.js";
import { moveLibraryCatalogItems } from "./modules/library-transfer.js";
import { installVideoScenes, captureCover } from "./modules/video-scenes.js";
import { createLibraryWallpaper } from "./modules/library-wallpaper.js";
import { createByteLimiter, runLimitedQueue } from "./modules/async-queue.js";
import { hashBrowserFile } from "./modules/file-hash.js";
import { comparePageFiles } from "./modules/page-order.js";
import { createMangaPreloader } from "./modules/manga-preloader.js";
import { createMangaTranslator } from "./modules/manga-translator/index.js";
import {
  bindReadingOptions, classifyImage, forgetImageReading, imagePosition, lastImageRead,
  imageReadingWidth, readingAnchor, readingOptions, readingPreferenceResolver, readingPreferences,
  rememberImagePosition, restoreReadingAnchor, scrollProgress, viewportSpace,
} from "./modules/image-reader.js";
import { clearPages as clearMangaTranslations } from "./modules/manga-translator/translation-cache.js";
import { buildFolderCoverIndex } from "./modules/folder-covers.js";
import {
  captureShelfCover,
  createShelfCoverPreviews,
} from "./modules/shelf-cover-previews.js";
import {
  createLocalTextSearch,
  extractSearchText,
} from "./modules/local-text-search.js";
import { readPhotoMetadata } from "./modules/photo-metadata.js";
import {
  GoogleDriveManager,
  isDriveAccountSlot,
  isGoogleDriveRecord,
  drivePreviewUrl,
  driveViewUrl,
} from "./modules/google-drive.js";

// ??? State ????????????????????????????????????????????????
let toastTimeout;
let privateVaultUI;
const scrubbedPrivateRevisions = new Set();
let db;
let hallUI;
let hallSettings = {};
let accountIdentities = {};
let unsubHallSettings, unsubAccountIdentities;
let minimumRating = 0;
const folderCreationLocks = new Map();
let legacyMigrationTask;
let legacyMigrationState = "idle";
let legacyMigrationMessage = "";
let accountModalReturnFocus = null;
let accountConnectReturnFocus = null;
let accountSearchValue = "";
let accountFilterValue = "all";
let accountReviewQueue = [];
const driveAccountRuntime = new Map();
const NAV_MEMORY_KEY = "vault_navigation_v1";
const FILE_DRAG_TYPE = "application/x-vault-file-ids";
const FOLDER_DRAG_TYPE = "application/x-vault-folder-id";
let libraryMoveQueue = Promise.resolve();
const DEFAULT_TAG_COLOR = "#4bce97";
const RECENTLY_VIEWED_KEY = "vault_recently_viewed_v1";
const PINNED_FOLDERS_KEY = "vault_pinned_folders_v1";
const DRIVE_THUMBNAIL_CACHE_KEY = "vault_drive_thumbnails_v1";
const DRIVE_THUMBNAIL_CACHE_TTL = 24 * 60 * 60 * 1000;
const DRIVE_THUMBNAIL_CACHE_LIMIT = 240;
const LAST_UPLOAD_ACCOUNT_KEY = "vault_last_upload_account_v1";
const LAST_SYNC_AT_KEY = "vault_last_sync_at_v1";
let currentSyncState = "";

function readStoredArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function readPersistedDriveThumbnails() {
  const now = Date.now();
  return readStoredArray(DRIVE_THUMBNAIL_CACHE_KEY).filter(
    (entry) =>
      entry?.id &&
      entry?.url &&
      Number.isFinite(entry.savedAt) &&
      now - entry.savedAt < DRIVE_THUMBNAIL_CACHE_TTL,
  );
}

function loadNavigationMemory(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

const savedTabSession = loadNavigationMemory(TAB_SESSION_KEY);
const libraryTabs = createLibraryTabs(savedTabSession, loadNavigationMemory(NAV_MEMORY_KEY));
let libraryTabBar, libraryPaneView;
let navigationSaveTimer;
let currentSearch = "";
let activeSearchTags = new Set();
let thumbQuality = localStorage.getItem("vault_thumb_quality") || "medium";
let activeAccountView =
  localStorage.getItem("vault_drive_account_view") || "all";
let pinnedFolderIds = new Set(readStoredArray(PINNED_FOLDERS_KEY));
let recentlyViewed = readStoredArray(RECENTLY_VIEWED_KEY)
  .filter((entry) => entry?.id && Number.isFinite(entry.viewedAt))
  .slice(0, 20);
let advancedFilters = { folderId: "", priority: "", dateFrom: "", dateTo: "" };
let slideshowTimer = null;
let folders = [];
let files = [];
let unsubFiles = null;
let unsubFolders = null;
let folderById = new Map();
let folderChildrenByParent = new Map();
let fileById = new Map();
let automaticFolderCovers = null;
let activeFileCountByFolder = new Map();
let activeFilesByFolder = new Map();
let descendantFileCountByFolder = new Map();
let descendantFolderCountByFolder = new Map();
let duplicateFileIds = new Set();
let dashboardRenderFrame = 0;
let dashboardRenderTimer = null;
let searchRenderTimer = null;
const navState = {
  section: savedTabSession.inLibrary === true ? "files" : "home",
  get folderId() { return libraryTabs.active.folderId; },
  get viewMode() { return libraryTabs.active.viewMode; },
  set viewMode(mode) { libraryTabs.active.viewMode = mode; },
  get contentScope() { return libraryTabs.active.contentScope; },
  set contentScope(scope) { libraryTabs.active.contentScope = scope; },
  expandedFolders: new Set([ROOT_ID, libraryTabs.active.folderId]),
};
const VIEW_BUTTONS = {
  grid: "viewGrid",
  list: "viewList",
  gallery: "viewGallery",
  folders: "viewFolders",
  timeline: "viewTimeline",
};
const UPLOAD_CONCURRENCY = 3;
const SMALL_UPLOAD_CONCURRENCY = 5;
const SMALL_UPLOAD_LIMIT = 5 * 1024 * 1024;
const reserveTransferBytes = createByteLimiter(32 * 1024 * 1024);
const FOLDER_NAME_LIMIT = 200;
const DEFAULT_PERSISTENT_AUTH_API_URL =
  "https://vault-auth.maiconsantossilvah-captura.workers.dev";
const uploadHashes = new WeakMap();
const localTextSearch = createLocalTextSearch();
let searchIndexQueue = Promise.resolve();
const photoMetadataCache = new WeakMap();

let cloudName = "";
let uploadPreset = "";
let googleClientId = "";
let persistentAuthApiUrl = "";
let driveManager = null;
let currentConfig = null;
const persistedDriveThumbnails = readPersistedDriveThumbnails();
const driveThumbnailCache = new Map(
  persistedDriveThumbnails.map((entry) => [entry.id, entry.url]),
);
const driveThumbnailSavedAt = new Map(
  persistedDriveThumbnails.map((entry) => [entry.id, entry.savedAt]),
);
const driveThumbnailRequests = new Map();
const driveObjectUrls = new Map();
const shelfCoverPreviews = createShelfCoverPreviews({
  getSource(id) {
    const file = fileById.get(id);
    if (
      !file || !isActiveFile(file) || file.fileType !== "image" ||
      file.missing || !isGoogleDriveRecord(file) || !matchesAccountView(file)
    ) return null;
    const slot = recordAccountSlot(file);
    if (!driveManager?.isConnected(slot)) return null;
    const driveFileId = file.driveFileId;
    const account = driveManager.getAccount(slot)?.email || "";
    const key = JSON.stringify([id, slot, account, driveFileId, file.contentHash]);
    return { id, slot, driveFileId, key };
  },
  getBlob: ({ slot, driveFileId }, signal) =>
    driveManager.getBlob(slot, driveFileId, true, { signal }),
});

// Move modal state
let fileToMove = null;
let bulkMoveMode = false;
let fileToDescribe = null;
let tagEditorResolve = null;
let tagEditorSelected = [];
let tagEditorColor = DEFAULT_TAG_COLOR;
let tagManagerSelectedKey = "";
let tagManagerDraftColor = DEFAULT_TAG_COLOR;
let tagManagerBusy = false;
let folderToCover = null;
let videoToCover = null;
let folderForActions = null;
let pendingFolderParentId = ROOT_ID;
const activeUploads = new Map();
const uploadBatches = new Set();
const failedUploadRetries = new Map();
let lightboxFiles = [];
let lightboxIndex = -1;
let lightboxZoom = 1;
let lightboxGeneration = 0;
let lightboxVideoUrl = null;
let lightboxInfoVisible =
  localStorage.getItem("vault_viewer_details") !== "hidden";
let lightboxFitMode = "fit";
let lightboxPrefetchTimer = null;
let lightboxReading = null;
let mangaState = {
  pages: [],
  index: 0,
  mode: localStorage.getItem("vault_manga_mode") || "horizontal",
  rtl: localStorage.getItem("vault_manga_direction") === "rtl",
  zoom: Number(localStorage.getItem("vault_manga_zoom") || "1"),
  fit: "auto",
};
let disposeMangaImages = () => {};
let mangaPreloader = null;
let mangaTranslator = null;
let nearbyMangaImages = new Set();
let mangaScrollFrame = 0;
let mangaPositionTimer;

// ??? DOM refs ?????????????????????????????????????????????
const $ = (id) => document.getElementById(id);
const folderList = $("folderList");
const breadcrumb = $("breadcrumb");
const storageBar = $("storageBar");
const storageText = $("storageText");
const fileInput = $("fileInput");
const dropOverlay = $("dropOverlay");
const lightbox = $("lightbox");
const lightboxInner = $("lightboxInner");
const lightboxInfo = $("lightboxInfo");
const lightboxTitle = $("lightboxTitle");
const lightboxType = $("lightboxType");
const lightboxPosition = $("lightboxPosition");
const lightboxFilmstrip = $("lightboxFilmstrip");
const lightboxInfoToggle = $("lightboxInfoToggle");
const lightboxPrev = $("lbPrevBtn");
const lightboxNext = $("lbNextBtn");
const folderModal = $("folderModal");
const folderNameInput = $("folderNameInput");
const folderAccountField = $("folderAccountField");
const folderAccountSelect = $("folderAccountSelect");
const configModal = $("configModal");
const uploadPanel = $("uploadPanel");
const uploadList = $("uploadList");
const moveModal = $("moveModal");
const moveFileName = $("moveFileName");
const moveFolderList = $("moveFolderList");
const sidebar = $("sidebar");
const mainEl = $("main");
const toast = $("toast");
const bulkBar = $("bulkBar");
const bulkCount = $("bulkCount");
const searchInput = $("searchInput");
const searchTagsToggle = $("searchTagsToggle");
const searchTagsPanel = $("searchTagsPanel");
const searchTagOptions = $("searchTagOptions");
const searchTagsCount = $("searchTagsCount");
const searchTagsLabel = $("searchTagsLabel");
const pinnedFoldersSection = $("pinnedFoldersSection");
const pinnedFolderList = $("pinnedFolderList");
const sortSelect = $("sortSelect");
const qualitySelect = $("qualitySelect");
const accountViewSelect = $("accountViewSelect");
const accountConnectBtn = $("accountConnectBtn");
const activityCenterBtn = $("activityCenterBtn");
const activityCount = $("activityCount");
const activitySummary = $("activitySummary");
const retryUploadsBtn = $("retryUploads");
const accountsModal = $("accountsModal");
const accountsGrid = $("accountsGrid");
const accountsSummary = $("accountsSummary");
const accountsSearch = $("accountsSearch");
const accountsFilter = $("accountsFilter");
const addDriveAccountBtn = $("addDriveAccountBtn");
const accountsEmpty = $("accountsEmpty");
const accountsLiveRegion = $("accountsLiveRegion");
const accountReviewBanner = $("accountReviewBanner");
const accountReviewTitle = $("accountReviewTitle");
const accountReviewText = $("accountReviewText");
const accountReviewAction = $("accountReviewAction");
const accountReviewSkip = $("accountReviewSkip");
const migrationLiveRegion = $("migrationLiveRegion");
const dashboard = $("dashboard");
const filesWorkspace = $("filesWorkspace");
const currentFolderTitle = $("currentFolderTitle");
const currentFolderMeta = $("currentFolderMeta");
const createSubfolderBtn = $("createSubfolderBtn");
const createSubfolderLabel = $("createSubfolderLabel");
const folderModalTitle = $("folderModalTitle");
const folderModalContext = $("folderModalContext");
const folderDestination = $("folderDestination");
const navHome = $("navHome");
const navFiles = $("navFiles");
const advFolderSelect = $("advFolderSelect");
const advPrioritySelect = $("advPrioritySelect");
const advDateFrom = $("advDateFrom");
const advDateTo = $("advDateTo");
const infoModal = $("infoModal");
const infoModalBody = $("infoModalBody");
const filterPanel = $("filterPanel");
const toolsPanel = $("toolsPanel");
const trashActions = $("trashActions");
const configError = $("configError");
const descriptionModal = $("descriptionModal");
const descriptionFileName = $("descriptionFileName");
const descriptionInput = $("descriptionInput");
const tagModal = $("tagModal");
const tagModalTitle = $("tagModalTitle");
const tagModalContext = $("tagModalContext");
const tagNameInput = $("tagNameInput");
const tagColorOptions = $("tagColorOptions");
const tagColorPicker = $("tagColorPicker");
const tagHexInput = $("tagHexInput");
const tagColorPreview = $("tagColorPreview");
const tagSelectedList = $("tagSelectedList");
const tagSelectedCount = $("tagSelectedCount");
const tagExistingList = $("tagExistingList");
const tagExistingCount = $("tagExistingCount");
const tagEditorError = $("tagEditorError");
const tagManagerModal = $("tagManagerModal");
const tagManagerSearch = $("tagManagerSearch");
const tagManagerSort = $("tagManagerSort");
const tagManagerStats = $("tagManagerStats");
const tagManagerList = $("tagManagerList");
const tagManagerEditor = $("tagManagerEditor");
const tagManagerPlaceholder = $("tagManagerPlaceholder");
const tagManagerEditingName = $("tagManagerEditingName");
const tagManagerEditingUsage = $("tagManagerEditingUsage");
const tagManagerNameInput = $("tagManagerNameInput");
const tagManagerColorPicker = $("tagManagerColorPicker");
const tagManagerHexInput = $("tagManagerHexInput");
const tagManagerColorPreview = $("tagManagerColorPreview");
const tagManagerMergeTarget = $("tagManagerMergeTarget");
const tagManagerError = $("tagManagerError");
const tagManagerStatus = $("tagManagerStatus");
const formModal = $("formModal");
const formModalTitle = $("formModalTitle");
const formModalBody = $("formModalBody");
const formModalCancel = $("formModalCancel");
const formModalConfirm = $("formModalConfirm");
const confirmModal = $("confirmModal");
const confirmModalTitle = $("confirmModalTitle");
const confirmModalMessage = $("confirmModalMessage");
const confirmModalApplyAllRow = $("confirmModalApplyAllRow");
const confirmModalApplyAll = $("confirmModalApplyAll");
const confirmModalApplyAllLabel = $("confirmModalApplyAllLabel");
const confirmModalCancel = $("confirmModalCancel");
const confirmModalConfirm = $("confirmModalConfirm");
const coverModal = $("coverModal");
const coverModalTitle = $("coverModalTitle");
const coverModalSub = $("coverModalSub");
const coverPickerGrid = $("coverPickerGrid");
const closeCoverModal = $("closeCoverModal");
const clearFolderCoverBtn = $("clearFolderCover");
const folderActionsModal = $("folderActionsModal");
const folderActionsTitle = $("folderActionsTitle");
const folderActionRename = $("folderActionRename");
const folderActionTags = $("folderActionTags");
const folderActionDelete = $("folderActionDelete");
const folderActionPin = $("folderActionPin");
const folderActionsClose = $("folderActionsClose");
const backupInput = $("backupInput");
const mangaReader = $("mangaReader");
const mangaStage = $("mangaStage");
const mangaTitle = $("mangaTitle");
const mangaCounter = $("mangaCounter");
const mangaModeHorizontal = $("mangaModeHorizontal");
const mangaModeVertical = $("mangaModeVertical");
const mangaPrev = $("mangaPrev");
const mangaNext = $("mangaNext");
const mangaReadingDirection = $("mangaReadingDirection");
const mangaZoomIn = $("mangaZoomIn");
const mangaZoomOut = $("mangaZoomOut");
const mangaFullscreen = $("mangaFullscreen");
const mangaClose = $("mangaClose");
const connectionStatus = $("connectionStatus");

// ??? Config persistence ???????????????????????????????????
const CFG_KEY = "vault_config_v2";

function persistNavigationMemory() {
  clearTimeout(navigationSaveTimer);
  try {
    const { folderId, viewMode, contentScope } = libraryTabs.active;
    localStorage.setItem(NAV_MEMORY_KEY, JSON.stringify({ folderId, viewMode, contentScope }));
    localStorage.setItem(TAB_SESSION_KEY, JSON.stringify(libraryTabs.snapshot(navState.section === "files")));
  } catch {
    // A navegação continua funcionando quando o armazenamento está bloqueado.
  }
}

function saveLibraryScroll(tab, scrollTop) {
  if (tab.scrollTop === scrollTop) return;
  tab.scrollTop = scrollTop;
  clearTimeout(navigationSaveTimer);
  navigationSaveTimer = setTimeout(persistNavigationMemory, 200);
}

window.addEventListener("pagehide", () => {
  libraryPaneView?.capture();
  persistNavigationMemory();
});

installAppearance();
syncSectionUI();

function loadConfig() {
  try {
    const cfg = JSON.parse(localStorage.getItem(CFG_KEY)) || null;
    if (cfg && "ownerEmail" in cfg) {
      delete cfg.ownerEmail;
      localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    }
    return cfg;
  } catch {
    return null;
  }
}
function saveConfig(cfg) {
  const sanitized = { ...cfg };
  delete sanitized.ownerEmail;
  localStorage.setItem(CFG_KEY, JSON.stringify(sanitized));
}
function clearConfig() {
  localStorage.removeItem(CFG_KEY);
}

// ??? Bootstrap ????????????????????????????????????????????
const savedCfg = loadConfig();
queueMicrotask(async () => {
  try {
    for (const entry of await readThumbnailCache()) {
      driveThumbnailCache.set(entry.id, entry.url);
      driveThumbnailSavedAt.set(entry.id, entry.savedAt);
    }
  } catch {
    /* Cache is optional. */
  }
  try {
    await localTextSearch.hydrate();
  } catch (e) {
    console.warn("Indice local indisponivel", e);
  }
  prefillConfig(savedCfg || {});
  await initApp(savedCfg || {});
  if (getLegacyConfig()) runLegacyMigration();
  else refreshLegacyNotice();
  if (!savedCfg) openConfigModal(false);
  qualitySelect.value = thumbQuality;
  accountViewSelect.value = isDriveAccountSlot(activeAccountView)
    ? activeAccountView
    : "all";
  activeAccountView = accountViewSelect.value;
  renderAccountControls();
  renderHistory();
  updateConnectionStatus();
  registerPwa();
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".file-actions")) closeActionMenus();
});

function prefillConfig(cfg) {
  const legacy = getLegacyConfig() || {};
  $("cfg_firebaseProjectId").value = legacy.projectId || "";
  $("cfg_firebaseApiKey").value = legacy.apiKey || "";
  $("cfg_cloudName").value = cfg.cloudName || "";
  $("cfg_uploadPreset").value = cfg.uploadPreset || "";
  $("cfg_googleClientId").value = cfg.googleClientId || "";
  $("cfg_persistentAuthApiUrl").value =
    cfg.persistentAuthApiUrl || DEFAULT_PERSISTENT_AUTH_API_URL;
  renderDriveAccountSlots();
}

function normalizeDriveAccounts(accounts = []) {
  const bySlot = new Map();
  accounts.forEach((account, index) => {
    if (!account || typeof account !== "object") return;
    const slot = isDriveAccountSlot(account.slot)
      ? account.slot.toLowerCase()
      : `ac${index + 1}`;
    const normalized = {
      slot,
      email: account.email || "",
      friendlyName: account.friendlyName || "",
      rootFolderId: account.rootFolderId || "",
      lastConnectedAt: account.lastConnectedAt || "",
      lastCheckedAt: account.lastCheckedAt || "",
      quota: account.quota || null,
      persistentId: account.persistentId || "",
      draft: !!account.draft,
    };
    if (
      !normalized.draft &&
      !normalized.email &&
      !normalized.friendlyName &&
      !normalized.rootFolderId &&
      !normalized.lastConnectedAt &&
      !normalized.lastCheckedAt &&
      !normalized.quota &&
      !normalized.persistentId
    )
      return;
    bySlot.set(slot, normalized);
  });
  return [...bySlot.values()].sort((left, right) => {
    const leftNumber = BigInt(left.slot.slice(2));
    const rightNumber = BigInt(right.slot.slice(2));
    return leftNumber < rightNumber ? -1 : leftNumber > rightNumber ? 1 : 0;
  });
}

function accountSequenceFrom(accounts = [], savedSequence = 0) {
  let highest = 0n;
  try {
    highest = BigInt(savedSequence || 0);
  } catch {}
  accounts.forEach((account, index) => {
    const slot = isDriveAccountSlot(account?.slot)
      ? account.slot.toLowerCase()
      : `ac${index + 1}`;
    const sequence = BigInt(slot.slice(2));
    if (sequence > highest) highest = sequence;
  });
  return highest.toString();
}

function configFromForm() {
  const rawAccounts =
    currentConfig?.driveAccounts || savedCfg?.driveAccounts || [];
  const previousAccounts = normalizeDriveAccounts(rawAccounts);
  return {
    ...(currentConfig || savedCfg || {}),
    googleClientId: $("cfg_googleClientId").value.trim(),
    persistentAuthApiUrl: $("cfg_persistentAuthApiUrl")
      .value.trim()
      .replace(/\/$/, ""),
    driveAccounts: previousAccounts,
    driveAccountSequence: accountSequenceFrom(
      rawAccounts,
      currentConfig?.driveAccountSequence || savedCfg?.driveAccountSequence,
    ),
    cloudName: $("cfg_cloudName").value.trim(),
    uploadPreset: $("cfg_uploadPreset").value.trim(),
  };
}

function openConfigModal(canCancel = true) {
  configModal.style.display = "flex";
  configModal.querySelector(".modal").scrollTop = 0;
  $("configKicker").textContent = canCancel
    ? "CONEXÃO E RECUPERAÇÃO"
    : "PRIMEIRO USO";
  $("configDesc").textContent = canCancel
    ? "Configure o Google Drive para enviar arquivos e guardar uma cópia dos metadados fora deste navegador."
    : "Explore agora. Configure o Google Drive quando quiser enviar arquivos e guardar uma cópia dos metadados fora deste navegador.";
  $("cancelConfig").style.display = canCancel ? "inline-flex" : "none";
  $("skipConfig").style.display = canCancel ? "none" : "inline-flex";
  showConfigError("");
}

// Botao de configuracao na sidebar
$("openConfigBtn").onclick = () => openConfigModal(true);
$("cancelConfig").onclick = () => {
  configModal.style.display = "none";
};
$("skipConfig").onclick = () => {
  configModal.style.display = "none";
  saveConfig(currentConfig || {});
  showToast(
    "Biblioteca local pronta. Conecte o Drive para enviar arquivos e proteger os metadados.",
  );
};

function showConfigError(message) {
  if (!configError) return;
  configError.textContent = message || "";
  configError.style.display = message ? "block" : "none";
}

function updateConnectionStatus() {
  if (!connectionStatus) return;
  const online = navigator.onLine;
  connectionStatus.dataset.state = online ? "online" : "offline";
  const accounts = driveManager?.getAccounts() || [];
  const connected = accounts.filter((account) => account.connected).length;
  connectionStatus.textContent = online
    ? accounts.length
      ? `Online · ${connected}/${accounts.length} Drive`
      : "Online · adicione uma conta"
    : "Sem conexão";
  refreshSyncStatus();
}

window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);

// ??? Reusable dialogs ?????????????????????????????????????
let formDialogResolve = null;
let formDialogFields = [];
let confirmDialogResolve = null;
let confirmDialogHasApplyAll = false;

function openFieldsDialog({ title, fields, confirmText = "Salvar" }) {
  return new Promise((resolve) => {
    formDialogResolve = resolve;
    formDialogFields = fields.map((field) => ({
      ...field,
      ...(field.type === "tags"
        ? { _tagValue: normalizeTagEntries(field.value) }
        : {}),
    }));
    formModalTitle.textContent = title;
    formModalConfirm.textContent = confirmText;
    formModalBody.innerHTML = formDialogFields.map(renderDialogField).join("");
    bindDialogTagPickers();
    formModal.classList.add("active");
    const first = formModalBody.querySelector(
      "input, textarea, select, [data-tag-picker]",
    );
    setTimeout(() => first?.focus(), 0);
  });
}

function renderDialogField(field) {
  const value = esc(field.value ?? "");
  const label = esc(field.label || field.name);
  const placeholder = esc(field.placeholder || "");
  const required = field.required ? " required" : "";
  const maxLength = field.maxlength ? ` maxlength="${field.maxlength}"` : "";
  const rows = field.rows || 4;

  if (field.type === "tags") {
    return `<div class="dialog-field dialog-tag-field">
      <span class="field-label">${label}</span>
      <button class="tag-picker-trigger" type="button" data-tag-picker="${esc(field.name)}">Escolher etiquetas</button>
      <div class="dialog-tag-summary" data-tag-summary="${esc(field.name)}">${renderTagPills(field._tagValue)}</div>
    </div>`;
  }

  if (field.type === "textarea") {
    return `<label class="field-label dialog-field">${label}<textarea class="modal-input" data-field="${esc(field.name)}" placeholder="${placeholder}" rows="${rows}"${maxLength}${required}>${value}</textarea></label>`;
  }

  if (field.type === "select") {
    const options = (field.options || [])
      .map((option) => {
        const selected =
          String(option.value) === String(field.value ?? "") ? " selected" : "";
        return `<option value="${esc(option.value)}"${selected}>${esc(option.label)}</option>`;
      })
      .join("");
    return `<label class="field-label dialog-field">${label}<select class="modal-input" data-field="${esc(field.name)}"${required}>${options}</select></label>`;
  }

  if (field.type === "checkbox") {
    const checked = field.value ? " checked" : "";
    return `<label class="dialog-checkbox"><input data-field="${esc(field.name)}" type="checkbox"${checked} /><span>${label}</span></label>`;
  }

  const type = field.type || "text";
  return `<label class="field-label dialog-field">${label}<input class="modal-input" data-field="${esc(field.name)}" type="${esc(type)}" value="${value}" placeholder="${placeholder}"${maxLength}${required} /></label>`;
}

function bindDialogTagPickers() {
  formDialogFields
    .filter((field) => field.type === "tags")
    .forEach((field) => {
      const button = formModalBody.querySelector(
        `[data-tag-picker="${CSS.escape(field.name)}"]`,
      );
      button?.addEventListener("click", async () => {
        const selected = await openTagPicker({
          title: field.pickerTitle || field.label || "Escolher etiquetas",
          context: field.pickerContext || "Selecione ou crie etiquetas.",
          selected: field._tagValue,
        });
        if (selected === null) return;
        field._tagValue = selected;
        const summary = formModalBody.querySelector(
          `[data-tag-summary="${CSS.escape(field.name)}"]`,
        );
        if (summary) summary.innerHTML = renderTagPills(selected);
      });
    });
}

function closeFieldsDialog(value) {
  formModal.classList.remove("active");
  const resolve = formDialogResolve;
  formDialogResolve = null;
  formDialogFields = [];
  if (resolve) resolve(value);
}

function collectDialogValues() {
  const values = {};
  formDialogFields.forEach((field) => {
    if (field.type === "tags") {
      values[field.name] = normalizeTagEntries(field._tagValue);
      return;
    }
    const input = formModalBody.querySelector(
      `[data-field="${CSS.escape(field.name)}"]`,
    );
    values[field.name] =
      field.type === "checkbox" ? !!input?.checked : (input?.value ?? "");
  });
  return values;
}

function openTextDialog(options) {
  return openFieldsDialog({
    title: options.title,
    confirmText: options.confirmText || "Salvar",
    fields: [
      {
        name: "value",
        label: options.label || options.title,
        value: options.value || "",
        placeholder: options.placeholder || "",
        type: options.multiline ? "textarea" : "text",
        maxlength: options.maxlength,
        rows: options.rows,
        required: options.required,
      },
    ],
  }).then((result) => (result ? result.value : null));
}

function openConfirmDialog({
  title = "Confirmar",
  message,
  confirmText = "Confirmar",
  danger = false,
  applyToAllLabel = "",
}) {
  return new Promise((resolve) => {
    confirmDialogResolve = resolve;
    confirmDialogHasApplyAll = !!applyToAllLabel;
    confirmModalTitle.textContent = title;
    confirmModalMessage.textContent = message || "";
    confirmModalApplyAllRow.hidden = !confirmDialogHasApplyAll;
    confirmModalApplyAll.checked = false;
    confirmModalApplyAllLabel.textContent = applyToAllLabel;
    confirmModalConfirm.textContent = confirmText;
    confirmModalConfirm.classList.toggle("danger", danger);
    confirmModal.classList.add("active");
    setTimeout(() => confirmModalCancel.focus(), 0);
  });
}

function closeConfirmDialog(value) {
  confirmModal.classList.remove("active");
  confirmModalConfirm.classList.remove("danger");
  const resolve = confirmDialogResolve;
  const result = confirmDialogHasApplyAll
    ? { confirmed: value, applyToAll: value && confirmModalApplyAll.checked }
    : value;
  confirmDialogResolve = null;
  confirmDialogHasApplyAll = false;
  confirmModalApplyAllRow.hidden = true;
  if (resolve) resolve(result);
}

formModalCancel.onclick = () => closeFieldsDialog(null);
function submitFieldsDialog() {
  const fields = [...formModalBody.querySelectorAll("input, select, textarea")];
  if (fields.some((field) => !field.reportValidity())) return;
  closeFieldsDialog(collectDialogValues());
}
formModalConfirm.onclick = submitFieldsDialog;
formModal.onclick = (e) => {
  if (e.target === formModal) closeFieldsDialog(null);
};
formModal.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submitFieldsDialog();
  if (e.key === "Escape") closeFieldsDialog(null);
});
confirmModalCancel.onclick = () => closeConfirmDialog(false);
confirmModalConfirm.onclick = () => closeConfirmDialog(true);
confirmModal.onclick = (e) => {
  if (e.target === confirmModal) closeConfirmDialog(false);
};
confirmModal.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeConfirmDialog(false);
  // Native buttons handle Enter; Cancel must never confirm a destructive action.
});

async function initApp(cfg) {
  try {
    db = await openLocalStore();
    cloudName = cfg.cloudName;
    uploadPreset = cfg.uploadPreset;
    googleClientId = cfg.googleClientId || "";
    persistentAuthApiUrl =
      cfg.persistentAuthApiUrl || DEFAULT_PERSISTENT_AUTH_API_URL;
    currentConfig = {
      ...cfg,
      persistentAuthApiUrl,
      driveAccounts: normalizeDriveAccounts(cfg.driveAccounts),
      driveAccountSequence: accountSequenceFrom(
        cfg.driveAccounts,
        cfg.driveAccountSequence,
      ),
    };
    if (!driveManager) {
      driveManager = new GoogleDriveManager({
        clientId: googleClientId,
        authApiUrl: persistentAuthApiUrl,
        accounts: currentConfig.driveAccounts,
        accountSequence: currentConfig.driveAccountSequence,
        onAccountsChange: persistDriveAccounts,
        onSessionInvalid: handleDriveSessionInvalid,
      });
    } else {
      driveManager.configure({
        clientId: googleClientId,
        authApiUrl: persistentAuthApiUrl,
        accounts: currentConfig.driveAccounts,
        accountSequence: currentConfig.driveAccountSequence,
      });
    }

    if (persistentAuthApiUrl) {
      try {
        await driveManager.restorePersistentConnections();
      } catch (error) {
        console.warn(
          "Autenticação persistente temporariamente indisponível",
          error,
        );
      }
    }

    configModal.style.display = "none";
    showConfigError("");
    configureDriveSync(driveManager);
    refreshSyncStatus();

    // Reset state
    navState.expandedFolders = new Set([ROOT_ID, navState.folderId]);
    libraryTabs.active.selectedIds.clear();
    exitSelectMode();

    listenFolders();
    listenFiles();
    listenHallSettings();
    renderAccountControls();
    renderDriveAccountSlots();
    renderAccountCenter();
    updateConnectionStatus();
    return true;
  } catch (e) {
    const message = "Erro ao conectar: " + e.message;
    openConfigModal(true);
    showConfigError(message);
    showToast(message, "error");
    console.error(e);
    return false;
  }
}

$("saveConfig").onclick = async () => {
  rememberLegacyForm();
  const cfg = configFromForm();
  if (
    cfg.googleClientId &&
    !cfg.googleClientId.endsWith(".apps.googleusercontent.com")
  ) {
    showConfigError(
      "Informe um OAuth Client ID válido do tipo aplicativo Web.",
    );
    showToast("Preencha os campos obrigatorios", "error");
    return;
  }
  if (cfg.persistentAuthApiUrl) {
    try {
      const api = new URL(cfg.persistentAuthApiUrl);
      const local = ["localhost", "127.0.0.1"].includes(api.hostname);
      if (api.protocol !== "https:" && !(local && api.protocol === "http:"))
        throw new Error("HTTPS obrigatório");
    } catch {
      showConfigError(
        "Informe uma URL HTTPS válida para a API de conexão persistente.",
      );
      return;
    }
  }
  showConfigError("");
  saveConfig(cfg);
  const connected = await initApp(cfg);
  if (connected && getLegacyConfig()) runLegacyMigration();
  if (connected && (cfg.persistentAuthApiUrl || cfg.googleClientId)) {
    openAccountsModal(accountConnectBtn);
    showToast("Configuração salva. Agora revise suas contas.", "success");
  }
};

async function persistDriveAccounts(accounts) {
  currentConfig = {
    ...(currentConfig || configFromForm()),
    driveAccounts: normalizeDriveAccounts(accounts),
    driveAccountSequence:
      driveManager?.getAccountSequence?.() ||
      accountSequenceFrom(
        accounts,
        currentConfig?.driveAccountSequence || savedCfg?.driveAccountSequence,
      ),
  };
  saveConfig(currentConfig);
  renderAccountControls();
  renderDriveAccountSlots();
  renderAccountCenter();
  updateConnectionStatus();
  updateStorageUI();
  scheduleDashboardUpdate();
}

function accountLabel(slot, includeEmail = true) {
  const account =
    driveManager?.getAccount(slot) ||
    normalizeDriveAccounts(currentConfig?.driveAccounts).find(
      (item) => item.slot === String(slot || "").toLowerCase(),
    );
  const tag = slotTag(slot);
  const identity =
    accountIdentities[slot]?.name ||
    account?.friendlyName ||
    (includeEmail ? account?.email : "");
  return identity ? `${tag} · ${identity}` : tag;
}

function accountFullLabel(slot) {
  const account =
    driveManager?.getAccount(slot) ||
    normalizeDriveAccounts(currentConfig?.driveAccounts).find(
      (item) => item.slot === String(slot || "").toLowerCase(),
    );
  const parts = [slotTag(slot), account?.friendlyName, account?.email].filter(
    Boolean,
  );
  return [...new Set(parts)].join(" · ");
}

function slotTag(slot) {
  const value = String(slot || "").toLowerCase();
  return isDriveAccountSlot(value)
    ? `Ac${value.slice(2)}`
    : value.toUpperCase();
}

function renderAccountControls() {
  if (!accountViewSelect) return;
  const accounts =
    driveManager?.getAccounts() ||
    normalizeDriveAccounts(currentConfig?.driveAccounts);
  accountViewSelect.innerHTML = [
    '<option value="all">Todas as contas</option>',
    ...accounts.map(
      (account) =>
        `<option value="${account.slot}">${esc(accountLabel(account.slot))}${account.connected ? " ✓" : " · precisa de atenção"}</option>`,
    ),
  ].join("");
  const requestedView = isDriveAccountSlot(activeAccountView)
    ? activeAccountView
    : "all";
  accountViewSelect.value = accounts.some(
    (account) => account.slot === requestedView,
  )
    ? requestedView
    : "all";
  activeAccountView = accountViewSelect.value;
  accountConnectBtn.textContent =
    activeAccountView === "all"
      ? "Central de contas"
      : driveManager?.isConnected(activeAccountView)
        ? `${slotTag(activeAccountView)} disponível`
        : `Revisar ${slotTag(activeAccountView)}`;
  accountConnectBtn.classList.toggle(
    "is-connected",
    activeAccountView !== "all" &&
      !!driveManager?.isConnected(activeAccountView),
  );
}

function renderDriveAccountSlots() {
  renderAccountCenter();
}

function accountRuntime(slot) {
  if (!driveAccountRuntime.has(slot))
    driveAccountRuntime.set(slot, { state: "", message: "", busy: false });
  return driveAccountRuntime.get(slot);
}

function handleDriveSessionInvalid(slot) {
  const account = driveManager?.getAccount(slot);
  const runtime = accountRuntime(slot);
  runtime.state = "attention";
  runtime.message = `O Google encerrou o acesso de ${slotTag(slot)}. Reconecte ${account?.email || "a conta configurada"} para continuar usando os arquivos dessa conta.`;
  renderAccountControls();
  renderAccountCenter();
  announceAccount(runtime.message);
}

function accountState(slot) {
  const account =
    driveManager?.getAccount(slot) ||
    normalizeDriveAccounts(currentConfig?.driveAccounts).find(
      (item) => item.slot === String(slot || "").toLowerCase(),
    );
  const runtime = accountRuntime(slot);
  if (!currentConfig?.persistentAuthApiUrl && !currentConfig?.googleClientId)
    return {
      key: "not_configured",
      label: "Configuração pendente",
      message: "Configure a API persistente ou o OAuth Client ID avançado.",
    };
  if (runtime.busy)
    return {
      key: "connecting",
      label: `Conectando ${slotTag(slot)}`,
      message: runtime.message || "Conclua a seleção na janela do Google.",
    };
  if (runtime.state === "wrong_account")
    return {
      key: "wrong_account",
      label: "Conta diferente",
      message: runtime.message,
    };
  if (runtime.state === "attention")
    return {
      key: "attention",
      label: "Precisa reconectar",
      message: runtime.message,
    };
  if (driveManager?.isConnected(slot))
    return {
      key: "connected",
      label: account?.persistentAvailable
        ? "Conexão persistente"
        : "Disponível nesta sessão",
      message:
        runtime.message ||
        (account?.persistentAvailable
          ? "O acesso será renovado automaticamente quando necessário."
          : "Arquivos e pastas desta conta estão disponíveis."),
    };
  if (account?.email)
    return {
      key: "attention",
      label: "Reconectar",
      message: `Reconecte ${account.email} para continuar usando os arquivos desta conta.`,
    };
  return {
    key: "unconfigured",
    label: "Não configurada",
    message:
      "Adicione um email ou conecte uma Conta Google para usar este espaço.",
  };
}

function formatRelativeDate(value) {
  if (!value) return "Ainda não verificada";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Ainda não verificada";
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return "Agora";
  if (seconds < 3600) return `Há ${Math.max(1, Math.round(seconds / 60))} min`;
  if (seconds < 86400) return `Há ${Math.round(seconds / 3600)} h`;
  return date.toLocaleDateString("pt-BR");
}

function quotaSummary(quota) {
  if (!quota?.limit) return { text: "Não informado pelo Google", pct: 0 };
  return {
    text: `${fmtSize(quota.usage || 0)} de ${fmtSize(quota.limit)}`,
    pct: Math.min(100, ((quota.usage || 0) / quota.limit) * 100),
  };
}

function accountFileStats(slot) {
  const records = files.filter(
    (file) => !file.deletedAt && recordAccountSlot(file) === slot,
  );
  return {
    count: records.length,
    missing: records.filter((file) => file.missing).length,
  };
}

function announceAccount(message) {
  if (accountsLiveRegion) accountsLiveRegion.textContent = message;
}

function renderAccountCenter() {
  if (!accountsGrid) return;
  if (navState.section === "home") renderHallAccounts();
  const accounts =
    driveManager?.getAccounts() ||
    normalizeDriveAccounts(
      currentConfig?.driveAccounts || savedCfg?.driveAccounts,
    );
  const queryText = normalizeSearchText(accountSearchValue);
  const visibleAccounts = accounts.filter((account) => {
    const state = accountState(account.slot);
    const haystack = normalizeSearchText(
      `${account.slot} ${account.friendlyName || ""} ${account.email || ""}`,
    );
    const matchesSearch = !queryText || haystack.includes(queryText);
    const matchesFilter =
      accountFilterValue === "all" ||
      (accountFilterValue === "connected" && state.key === "connected") ||
      (accountFilterValue === "attention" &&
        ["attention", "wrong_account", "not_configured"].includes(state.key)) ||
      (accountFilterValue === "unconfigured" &&
        ["unconfigured", "not_configured"].includes(state.key));
    return matchesSearch && matchesFilter;
  });
  const connectedCount = accounts.filter((account) =>
    driveManager?.isConnected(account.slot),
  ).length;
  const attentionCount = accounts.filter((account) =>
    ["attention", "wrong_account", "not_configured"].includes(
      accountState(account.slot).key,
    ),
  ).length;
  accountsSummary.textContent = accounts.length
    ? `${connectedCount} de ${accounts.length} ${accounts.length === 1 ? "conta disponível" : "contas disponíveis"}${persistentAuthApiUrl ? " com renovação automática" : " nesta sessão"}${attentionCount ? ` · ${attentionCount} ${attentionCount === 1 ? "precisa" : "precisam"} de atenção` : ""}.`
    : "Nenhuma conta adicionada. Conecte quantas Contas Google precisar.";
  accountsGrid.innerHTML = visibleAccounts
    .map((account) => {
      const state = accountState(account.slot);
      const stats = accountFileStats(account.slot);
      const quota = quotaSummary(account.quota);
      const canOpen = state.key === "connected";
      const primaryLabel =
        state.key === "connected"
          ? "Atualizar"
          : account.email
            ? "Reconectar"
            : "Conectar";
      const canRemove = !canOpen && !account.persistentId && stats.count === 0;
      return `<article class="drive-account-card" data-slot="${account.slot}" data-state="${state.key}" data-busy="${accountRuntime(account.slot).busy}" aria-busy="${accountRuntime(account.slot).busy}">
      <div class="account-card-heading">
        <span class="account-badge">${slotTag(account.slot)}</span>
        <div class="account-card-identity"><strong>${esc(account.friendlyName || account.email || "Conta sem nome")}</strong><span>${esc(account.email || "Nenhum email definido")}</span><span class="account-state">${esc(state.label)}</span></div>
      </div>
      <div class="account-card-fields">
        <label>Nome amigável<input class="modal-input account-friendly-name" value="${esc(account.friendlyName || "")}" placeholder="Ex.: Fotos pessoais" maxlength="40" /></label>
        <label>Email esperado<input class="modal-input account-email" type="email" value="${esc(account.email || "")}" placeholder="conta@gmail.com" /></label>
      </div>
      <p class="account-card-message">${esc(state.message)}</p>
      <div class="account-card-meta">
        <div class="account-meta-item"><span>Última atualização</span><strong>${esc(formatRelativeDate(account.lastCheckedAt || account.lastConnectedAt))}</strong></div>
        <div class="account-meta-item"><span>Itens no VAULT</span><strong>${stats.count}${stats.missing ? ` · ${stats.missing} conflito(s)` : ""}</strong></div>
        <div class="account-meta-item account-quota"><span>Armazenamento Google</span><strong>${esc(quota.text)}</strong><div class="account-quota-bar" aria-hidden="true"><span style="--quota-pct:${quota.pct.toFixed(1)}%"></span></div></div>
      </div>
      <div class="account-card-actions">
        <button class="primary account-primary-action" type="button" ${accountRuntime(account.slot).busy ? "disabled" : ""}>${esc(primaryLabel)}</button>
        <button class="account-view-action" type="button" ${canOpen ? "" : "disabled"}>Ver arquivos</button>
        <button class="account-open-drive" type="button" ${canOpen ? "" : "disabled"}>Abrir VAULT no Drive</button>
        <button class="account-check-action" type="button" ${canOpen ? "" : "disabled"}>Verificar</button>
        <button class="account-appearance-action" type="button">Nome, cor e iniciais</button>
        ${account.persistentId ? '<button class="account-disconnect-action" type="button">Desconectar</button>' : ""}
        ${canRemove ? '<button class="account-remove-action" type="button">Remover</button>' : ""}
      </div>
    </article>`;
    })
    .join("");
  accountsEmpty.hidden = visibleAccounts.length > 0;
  if (!visibleAccounts.length) {
    accountsEmpty.innerHTML = accounts.length
      ? "<strong>Nenhuma conta encontrada</strong><span>Altere a busca ou os filtros para ver suas contas.</span>"
      : '<strong>Conecte sua primeira conta</strong><span>A Central cresce com você e não possui limite de contas.</span><button class="modal-btn confirm accounts-empty-add" type="button">Adicionar conta</button>';
    accountsEmpty
      .querySelector(".accounts-empty-add")
      ?.addEventListener("click", (event) =>
        addDriveAccount(event.currentTarget),
      );
  }
  bindAccountCardActions();
  updateConnectionStatus();
}

function bindAccountCardActions() {
  accountsGrid?.querySelectorAll(".drive-account-card").forEach((card) => {
    const slot = card.dataset.slot;
    const account = driveManager?.getAccount(slot);
    const nameInput = card.querySelector(".account-friendly-name");
    const emailInput = card.querySelector(".account-email");
    card.querySelector(".account-appearance-action").onclick = async () => {
      const old = accountIdentities[slot] || {};
      const values = await openFieldsDialog({
        title: "Identidade da conta",
        fields: [
          {
            name: "name",
            label: "Nome de exibição",
            value: old.name || account?.friendlyName || "",
            maxlength: 40,
          },
          {
            name: "color",
            label: "Cor",
            type: "color",
            value: old.color || "#4bce97",
          },
          {
            name: "initials",
            label: "Iniciais",
            value: old.initials || slotTag(slot),
            maxlength: 4,
          },
        ],
      });
      if (values)
        try {
          await setDoc(doc(db, "vault_account_identity", slot), {
            ...values,
            color: /^#[\da-f]{6}$/i.test(values.color)
              ? values.color
              : "#4bce97",
            accountSlot: slot,
          });
        } catch (error) {
          showToast(error.message, "error");
        }
    };
    const saveIdentity = async () => {
      if (!account) return;
      const previousEmail = account.email || "";
      account.friendlyName = nameInput.value.trim();
      if (accountIdentities[slot])
        await setDoc(doc(db, "vault_account_identity", slot), {
          ...accountIdentities[slot],
          name: account.friendlyName,
        });
      account.email = emailInput.value.trim();
      if (
        previousEmail.toLowerCase() !== account.email.toLowerCase() &&
        driveManager.isConnected(slot)
      ) {
        await driveManager.disconnect(slot);
        const runtime = accountRuntime(slot);
        runtime.state = "attention";
        runtime.message = account.email
          ? `O email de ${slotTag(slot)} foi alterado. Conecte ${account.email} para confirmar a nova conta.`
          : `O email de ${slotTag(slot)} foi removido. Conecte novamente para identificar a conta.`;
      }
      if (driveManager.isConnected(slot)) {
        await driveManager
          .updatePersistentAccount(slot)
          .catch((error) =>
            console.warn("Nome persistente não atualizado", error),
          );
      }
      await persistDriveAccounts(driveManager.getAccounts());
    };
    nameInput.addEventListener("change", saveIdentity);
    emailInput.addEventListener("change", saveIdentity);
    card.querySelector(".account-primary-action").onclick = (event) => {
      if (accountState(slot).key === "connected")
        refreshDriveAccountHealth(slot, {
          verifyRecords: false,
          trigger: event.currentTarget,
        });
      else connectDriveSlot(slot, event.currentTarget);
    };
    card.querySelector(".account-view-action").onclick = () =>
      viewOnlyAccount(slot);
    card.querySelector(".account-open-drive").onclick = (event) =>
      openDriveRoot(slot, event.currentTarget);
    card.querySelector(".account-check-action").onclick = (event) =>
      refreshDriveAccountHealth(slot, {
        verifyRecords: true,
        trigger: event.currentTarget,
      });
    const disconnectButton = card.querySelector(".account-disconnect-action");
    if (disconnectButton) {
      disconnectButton.onclick = async () => {
        const confirmed = await openConfirmDialog({
          title: `Desconectar ${slotTag(slot)}`,
          message:
            "O acesso persistente será revogado. Os arquivos no Google Drive não serão apagados.",
          confirmText: "Desconectar",
          danger: true,
        });
        if (!confirmed) return;
        try {
          await driveManager.disconnect(slot);
          const runtime = accountRuntime(slot);
          runtime.state = "attention";
          runtime.message = `${slotTag(slot)} foi desconectada. Os arquivos permanecem no Google Drive.`;
          await persistDriveAccounts(driveManager.getAccounts());
          showToast(`${slotTag(slot)} desconectada`, "success");
        } catch (error) {
          showToast(friendlyDriveError(error, slot, account?.email), "error");
        }
      };
    }
    const removeButton = card.querySelector(".account-remove-action");
    if (removeButton) {
      removeButton.onclick = async () => {
        const confirmed = await openConfirmDialog({
          title: `Remover ${slotTag(slot)} da Central`,
          message:
            "Este espaço vazio será removido da Central. Nenhum arquivo do Google Drive será apagado.",
          confirmText: "Remover",
          danger: true,
        });
        if (!confirmed) return;
        try {
          await driveManager.removeAccount(slot);
          driveAccountRuntime.delete(slot);
          if (activeAccountView === slot) activeAccountView = "all";
          renderAccountControls();
          renderAccountCenter();
          showToast(`${slotTag(slot)} removida da Central`, "success");
        } catch (error) {
          showToast(error.message, "error");
        }
      };
    }
  });
}

async function addDriveAccount(trigger = document.activeElement) {
  if (!driveManager) {
    openConfigModal(true);
    return;
  }
  try {
    const account = await driveManager.addAccount();
    renderAccountControls();
    renderAccountCenter();
    announceAccount(`${slotTag(account.slot)} adicionada. Abrindo o Google.`);
    const connectButton = accountsGrid?.querySelector(
      `[data-slot="${account.slot}"] .account-primary-action`,
    );
    await connectDriveSlot(account.slot, connectButton || trigger);
  } catch (error) {
    showToast(error.message, "error");
  }
}

function openAccountsModal(returnFocus = document.activeElement) {
  if (!currentConfig || (!persistentAuthApiUrl && !googleClientId)) {
    openConfigModal(true);
    showToast(
      "Configure a conexão persistente do Google Drive primeiro.",
      "error",
    );
    return;
  }
  accountModalReturnFocus = returnFocus;
  renderAccountCenter();
  accountsModal.classList.add("active");
  setTimeout(() => accountsSearch?.focus(), 0);
}

function closeAccountsModal() {
  accountsModal?.classList.remove("active");
  accountReviewQueue = [];
  accountReviewBanner.hidden = true;
  const returnTargetIsVisible =
    accountModalReturnFocus?.isConnected &&
    accountModalReturnFocus.getClientRects().length > 0 &&
    getComputedStyle(accountModalReturnFocus).visibility !== "hidden";
  (returnTargetIsVisible
    ? accountModalReturnFocus
    : $("openConfigBtn")
  )?.focus?.();
  accountModalReturnFocus = null;
}

function friendlyDriveError(
  error,
  slot = "",
  email = "",
  action = "usar o Drive",
) {
  const raw = String(error?.message || error || "");
  const code = String(error?.code || "");
  const tag = slot ? slotTag(slot) : "a conta";
  const wrongAccount = raw.match(
    /A conta escolhida foi ([^,]+), mas (AC[1-9]\d*) esta configurada como (.+)$/i,
  );
  if (wrongAccount)
    return `Você escolheu ${wrongAccount[1]}, mas ${slotTag(wrongAccount[2].toLowerCase())} está configurada para ${wrongAccount[3]}. Escolha a conta correta ou altere o email de ${slotTag(wrongAccount[2].toLowerCase())}.`;
  if (["popup_timeout", "popup_navigation_failed"].includes(code)) return raw;
  if (/popup|janela|blocked|failed_to_open/i.test(`${code} ${raw}`))
    return "Não foi possível abrir o Google. Permita pop-ups para este site e tente novamente.";
  if (/invalid_grant|401|invalid.?token|token.*expir/i.test(`${code} ${raw}`))
    return `O Google encerrou o acesso de ${tag}. Reconecte ${email || "a conta configurada"} para continuar usando os arquivos dessa conta.`;
  if (/network|rede|fetch|offline/i.test(`${code} ${raw}`))
    return `Não foi possível ${action} porque a internet ou o Google está indisponível. Verifique a conexão e tente novamente.`;
  if (/cancel|closed/i.test(`${code} ${raw}`))
    return "A conexão foi cancelada. Quando estiver pronto, tente novamente e conclua a seleção no Google.";
  return raw || `Não foi possível ${action}. Tente novamente.`;
}

async function connectDriveSlot(slot, trigger = document.activeElement) {
  if (
    !driveManager ||
    (!persistentAuthApiUrl && !googleClientId) ||
    (persistentAuthApiUrl &&
      persistentAuthApiUrl !==
        $("cfg_persistentAuthApiUrl").value.trim().replace(/\/$/, "")) ||
    (!persistentAuthApiUrl &&
      googleClientId !== $("cfg_googleClientId").value.trim())
  ) {
    showToast(
      "Salve a configuração de conexão antes de conectar as contas.",
      "error",
    );
    openConfigModal(true);
    return false;
  }
  const account = driveManager.getAccount(slot);
  const expectedEmail = account?.email || "";
  const runtime = accountRuntime(slot);
  accountConnectReturnFocus = trigger;
  runtime.busy = true;
  runtime.state = "connecting";
  runtime.message = `Conectando ${slotTag(slot)}. Conclua a seleção na janela do Google.`;
  renderAccountCenter();
  announceAccount(runtime.message);
  try {
    showToast(`Abrindo login de ${slotTag(slot)}...`);
    const connectedAccount = await driveManager.connect(slot, expectedEmail);
    runtime.state = "connected";
    runtime.message = driveManager.usesPersistentAuth()
      ? `${slotTag(slot)} continuará conectada e será renovada automaticamente.`
      : `${slotTag(slot)} está disponível nesta sessão.`;
    await persistDriveAccounts(driveManager.getAccounts());
    await refreshDriveAccountHealth(slot, { silent: true });
    await syncAccount(slot).catch((error) => showToast(error.message, "error"));
    if (getLegacyConfig()) await runLegacyMigration();
    showToast(
      `${slotTag(slot)} conectada: ${connectedAccount.email}`,
      "success",
    );
    announceAccount(
      `${slotTag(slot)} conectada como ${connectedAccount.email}.`,
    );
    updateDashboard();
    renderGrid();
    advanceAccountReview(slot, true);
    return true;
  } catch (error) {
    const message = friendlyDriveError(
      error,
      slot,
      expectedEmail,
      "conectar esta conta",
    );
    runtime.state = /configurada como|escolheu/i.test(
      String(error?.message || ""),
    )
      ? "wrong_account"
      : "attention";
    runtime.message = message;
    showToast(message, "error");
    announceAccount(message);
    advanceAccountReview(slot, false);
    return false;
  } finally {
    runtime.busy = false;
    renderAccountCenter();
    const originalTrigger = accountConnectReturnFocus;
    const replacementTrigger = accountsGrid?.querySelector(
      `[data-slot="${slot}"] .account-primary-action`,
    );
    (document.contains(originalTrigger)
      ? originalTrigger
      : replacementTrigger
    )?.focus?.();
    accountConnectReturnFocus = null;
  }
}

function viewOnlyAccount(slot) {
  activeAccountView = slot;
  localStorage.setItem("vault_drive_account_view", slot);
  accountViewSelect.value = slot;
  libraryPaneView?.capture();
  reconcileLibraryTabs();
  rebuildFolderIndexes();
  rebuildFileIndexes();
  renderAccountControls();
  renderFolderList();
  populateFolderFilter();
  updateStorageUI();
  updateDashboard();
  renderGrid();
  closeAccountsModal();
}

async function refreshDriveAccountHealth(
  slot,
  { silent = false, verifyRecords = false, trigger = null } = {},
) {
  const account = driveManager?.getAccount(slot);
  if (!driveManager?.isConnected(slot)) {
    const message = `${slotTag(slot)} não está disponível. Reconecte ${account?.email || "a conta"} e tente novamente.`;
    if (!silent) showToast(message, "error");
    return false;
  }
  const runtime = accountRuntime(slot);
  runtime.busy = true;
  runtime.message = `Atualizando informações de ${slotTag(slot)}...`;
  renderAccountCenter();
  try {
    await driveManager.getAbout(slot);
    if (verifyRecords) await verifyDriveRecordsForSlot(slot);
    runtime.state = "connected";
    runtime.message = `${slotTag(slot)} verificada com sucesso.`;
    if (!silent) showToast(runtime.message, "success");
    return true;
  } catch (error) {
    if (driveManager.isConnected(slot)) {
      runtime.state = "connected";
      runtime.message =
        "Conta disponível; o Google não liberou os dados de armazenamento nesta verificação.";
      if (!silent) showToast(runtime.message);
      return true;
    }
    runtime.state = "attention";
    runtime.message = friendlyDriveError(
      error,
      slot,
      account?.email,
      "atualizar esta conta",
    );
    if (!silent) showToast(runtime.message, "error");
    return false;
  } finally {
    runtime.busy = false;
    renderAccountCenter();
    trigger?.focus?.();
  }
}

async function openDriveRoot(slot, trigger) {
  const account = driveManager?.getAccount(slot);
  let popup = null;
  try {
    if (!driveManager?.isConnected(slot))
      throw new Error(`Conecte ${slotTag(slot)} antes de abrir a pasta VAULT.`);
    popup = window.open("about:blank", "_blank");
    if (!popup) throw new Error("popup_failed_to_open");
    const url = await driveManager.getRootFolderUrl(slot);
    popup.location.replace(url);
    refreshDriveAccountHealth(slot, { silent: true });
  } catch (error) {
    popup?.close?.();
    showToast(
      friendlyDriveError(error, slot, account?.email, "abrir a pasta VAULT"),
      "error",
    );
  } finally {
    trigger?.focus?.();
  }
}

function problemAccountSlots() {
  return (driveManager?.getAccounts() || [])
    .map((account) => account.slot)
    .filter((slot) => accountState(slot).key !== "connected");
}

function startAccountReview() {
  accountReviewQueue = problemAccountSlots();
  if (!accountReviewQueue.length) {
    showToast("Todas as contas estão disponíveis nesta sessão.", "success");
    return;
  }
  accountReviewBanner.hidden = false;
  renderAccountReviewStep();
}

function renderAccountReviewStep() {
  const slot = accountReviewQueue[0];
  if (!slot) {
    accountReviewBanner.hidden = true;
    announceAccount("Revisão concluída.");
    showToast("Revisão de contas concluída", "success");
    return;
  }
  const state = accountState(slot);
  accountReviewTitle.textContent = `Revisando ${accountFullLabel(slot)}`;
  accountReviewText.textContent = `${state.label}. ${state.message}`;
  accountReviewAction.textContent = "Conectar esta conta";
}

function advanceAccountReview(slot, success) {
  if (accountReviewQueue[0] !== slot) return;
  if (success) accountReviewQueue.shift();
  renderAccountReviewStep();
}

$("closeAccountsModal")?.addEventListener("click", closeAccountsModal);
$("accountsDone")?.addEventListener("click", closeAccountsModal);
$("accountsAdvancedConfig")?.addEventListener("click", () => {
  accountsModal.classList.remove("active");
  openConfigModal(true);
});
$("openAccountsFromConfig")?.addEventListener("click", () => {
  configModal.style.display = "none";
  openAccountsModal(accountConnectBtn);
});
accountsSearch?.addEventListener("input", () => {
  accountSearchValue = accountsSearch.value;
  renderAccountCenter();
});
accountsFilter?.addEventListener("change", () => {
  accountFilterValue = accountsFilter.value;
  renderAccountCenter();
});
$("reviewAccountsBtn")?.addEventListener("click", startAccountReview);
addDriveAccountBtn?.addEventListener("click", (event) =>
  addDriveAccount(event.currentTarget),
);
accountReviewAction?.addEventListener("click", (event) => {
  const slot = accountReviewQueue[0];
  if (!slot) return;
  connectDriveSlot(slot, event.currentTarget);
});
accountReviewSkip?.addEventListener("click", () => {
  accountReviewQueue.shift();
  renderAccountReviewStep();
});
accountsModal?.addEventListener("click", (event) => {
  if (event.target === accountsModal) closeAccountsModal();
});
accountsModal?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeAccountsModal();
});

// ??? índice local listeners ??????????????????????????????????
let catalogRenderQueued = false;

function scheduleCatalogRender() {
  if (catalogRenderQueued) return;
  catalogRenderQueued = true;
  queueMicrotask(() => {
    catalogRenderQueued = false;
    renderTagSearchOptions();
    renderGrid();
    renderAccountCenter();
  });
}

function listenFolders() {
  if (unsubFolders) unsubFolders();
  unsubFolders = onSnapshot(
    query(collection(db, "vault_folders"), orderBy("createdAt", "asc")),
    (snap) => {
      folders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const validFolderIds = new Set(folders.map((folder) => folder.id));
      const validPinnedIds = [...pinnedFolderIds].filter((id) =>
        validFolderIds.has(id),
      );
      if (validPinnedIds.length !== pinnedFolderIds.size) {
        pinnedFolderIds = new Set(validPinnedIds);
        persistPinnedFolders();
      }
      const previousFolders = folderById;
      rebuildFolderIndexes();
      reconcileLibraryTabs(previousFolders);
      renderBreadcrumb();
      renderFolderList();
      populateFolderFilter();
      scheduleCatalogRender();
      scrubPrivateTraces(snap.protectedRecords).catch((error) =>
        console.warn("Limpeza de dados privados pendente", error),
      );
    },
    (err) => {
      openConfigModal(true);
      showConfigError(
        "Nao foi possivel ler as pastas. Confira as credenciais e regras do índice local.",
      );
      showToast("Erro ao carregar pastas: " + err.message, "error");
    },
  );
}

function listenFiles() {
  if (unsubFiles) unsubFiles();
  unsubFiles = onSnapshot(
    query(collection(db, "vault_files"), orderBy("createdAt", "desc")),
    (snap) => {
      files = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      files.forEach((file) => localTextSearch.unblock(file.id));
      scrubPrivateTraces(snap.protectedRecords).catch((error) =>
        console.warn("Limpeza de dados privados pendente", error),
      );
      refreshLegacyNotice();
      rebuildFileIndexes();
      updateStorageUI();
      scheduleDashboardUpdate();
      scheduleCatalogRender();
    },
    (err) => {
      openConfigModal(true);
      showConfigError(
        "Nao foi possivel ler os arquivos. Confira as credenciais e regras do índice local.",
      );
      showToast("Erro ao carregar arquivos: " + err.message, "error");
    },
  );
}

function listenHallSettings() {
  unsubHallSettings?.();
  unsubAccountIdentities?.();
  unsubHallSettings = onSnapshot(
    collection(db, "vault_scope_settings"),
    (snap) => {
      hallSettings = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
      applyScopeAppearance();
      scheduleCatalogRender();
      hallUI?.render();
    },
    (e) => showToast(e.message, "error"),
  );
  unsubAccountIdentities = onSnapshot(
    collection(db, "vault_account_identity"),
    (snap) => {
      accountIdentities = Object.fromEntries(
        snap.docs.map((d) => [d.id, d.data()]),
      );
      renderAccountControls();
      renderAccountCenter();
      renderHallAccounts();
      hallUI?.render();
    },
    (e) => showToast(e.message, "error"),
  );
}

async function saveScopeSettings(scope, settings) {
  if (!db) throw new Error("Abra o acervo antes de editar o hall.");
  if (settings === null)
    await deleteDoc(doc(db, "vault_scope_settings", scope));
  else
    await setDoc(doc(db, "vault_scope_settings", scope), {
      ...normalizeSettings(settings),
      scopeKey: scope,
      accountSlot: scope === "all" ? "" : scope,
    });
}

function applyScopeAppearance() {
  const config = scopeSettings(hallSettings, activeAccountView);
  if (config.accentColor)
    mainEl.style.setProperty("--accent", config.accentColor);
  else mainEl.style.removeProperty("--accent");
  document.body.dataset.accountBadges = String(config.showAccountBadges);
  return config.grid;
}

function applyGridAppearance(fileGrid, tab, scopeGrid) {
  const folderConfig = getFolder(tab.folderId)?.grid || {};
  const grid = { ...scopeGrid, ...folderConfig };
  fileGrid.dataset.density = grid.density;
  fileGrid.dataset.aspect = grid.aspect;
  fileGrid.dataset.layout = grid.layout;
  fileGrid.dataset.hover = grid.hover;
  fileGrid.style.setProperty("--catalog-gap", `${grid.gap}px`);
  fileGrid.style.setProperty("--catalog-radius", `${grid.radius}px`);
}

async function setFileRating(id, rating) {
  try {
    await updateDoc(doc(db, "vault_files", id), { rating });
    const file = fileById.get(id);
    if (
      file &&
      currentLightboxFile()?.id === id &&
      lightbox.classList.contains("active")
    )
      mountRatingControls(file);
  } catch (e) {
    showToast(e.message, "error");
  }
}

function mountRatingControls(file) {
  lightboxInfo.querySelector(".rating-panel")?.remove();
  const panel = document.createElement("section");
  panel.className = "lb-panel-section rating-panel";
  panel.innerHTML = `<h2>Avaliação</h2><div class="rating-controls" role="group" aria-label="Avaliação de 0 a 5 estrelas">${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-rating="${n}" aria-label="${n} estrela${n > 1 ? "s" : ""}" aria-pressed="${file.rating === n}">${n <= file.rating ? "★" : "☆"}</button>`).join("")}<button type="button" data-rating="0" aria-label="Remover avaliação">0</button></div><button type="button" class="utility-btn" data-pin>Fixar / editar destaque</button>`;
  panel.querySelectorAll("[data-rating]").forEach((b) => {
    b.onclick = () => setFileRating(file.id, Number(b.dataset.rating));
  });
  panel.querySelector("[data-pin]").onclick = () =>
    hallUI
      .editPin(fileById.get(file.id) || file)
      .catch((e) => showToast(e.message, "error"));
  lightboxInfo.prepend(panel);
}

function renderLinkedFolderControls(folder) {
  let panel = $("linkedFolderControls");
  if (!panel) {
    panel = document.createElement("div");
    panel.id = "linkedFolderControls";
    panel.className = "linked-folder-controls";
    currentFolderMeta.after(panel);
  }
  const accounts = folderAccounts(folder || {});
  panel.hidden = accounts.length < 2;
  if (panel.hidden) return;
  panel.innerHTML = `<label><input type="checkbox" id="includeLinkedAccounts"${libraryTabs.active.includeLinkedAccounts ? " checked" : ""}> Incluir contas vinculadas</label><label>Conta nesta pasta <select id="linkedFolderAccountFilter"><option value="all">Todas as contas vinculadas</option>${accounts.map((slot) => `<option value="${slot}"${libraryTabs.active.linkedAccountFilter === slot ? " selected" : ""}>${esc(accountLabel(slot))}</option>`).join("")}</select></label>`;
  $("includeLinkedAccounts").onchange = (e) => {
    libraryTabs.active.includeLinkedAccounts = e.target.checked;
    libraryTabs.active.linkedAccountFilter = "all";
    closeLightbox();
    renderGrid();
  };
  $("linkedFolderAccountFilter").onchange = (e) => {
    libraryTabs.active.linkedAccountFilter = e.target.value;
    closeLightbox();
    renderGrid();
  };
}

async function editFolderLinks(folder) {
  const accounts = driveManager?.getAccounts() || [];
  const linked = folderAccounts(folder);
  const values = await openFieldsDialog({
    title: `Vincular “${folder.name}”`,
    fields: [
      ...accounts.map((a) => ({
        name: a.slot,
        label: `${accountLabel(a.slot)}${a.connected ? "" : " · precisa de atenção"}`,
        type: "checkbox",
        value: linked.includes(a.slot),
      })),
      {
        name: "uploadPolicy",
        label: "Destino dos envios",
        type: "select",
        value: folder.uploadPolicy || "active",
        options: [
          { value: "active", label: "Conta ativa" },
          { value: "most_free", label: "Mais espaço livre" },
          { value: "ask", label: "Perguntar a cada envio" },
        ],
      },
    ],
  });
  if (!values) return;
  const selected = accounts.filter((a) => values[a.slot]).map((a) => a.slot);
  const candidates = folders.filter(
    (f) =>
      f.id !== folder.id &&
      !f.deletedAt &&
      (f.parentId || null) === (folder.parentId || null) &&
      f.name.trim().toLocaleLowerCase() ===
        folder.name.trim().toLocaleLowerCase() &&
      folderAccounts(f).every((slot) => selected.includes(slot)),
  );
  const mergeIds = [];
  for (const candidate of candidates) {
    if (
      await openConfirmDialog({
        title: "Mesclar pasta equivalente?",
        message: `“${candidate.name}” em ${accountLabel(recordAccountSlot(candidate))} será reunida nesta pasta. Somente os metadados serão reorganizados; os arquivos continuarão em suas contas.`,
        confirmText: "Mesclar",
      })
    )
      mergeIds.push(candidate.id);
  }
  const plan = planFolderLinks(folder, selected, folders, files, mergeIds);
  if (
    plan.removed.length &&
    !(await openConfirmDialog({
      title: "Desvincular conta da pasta?",
      message: `${plan.detached} arquivo(s) passarão a ficar sem pasta nas contas de origem. Nenhum arquivo será apagado.`,
      confirmText: "Desvincular",
    }))
  )
    return;
  plan.changes.at(-1).data.uploadPolicy = values.uploadPolicy;
  await updateCatalogBatch(db, plan.changes);
  libraryTabs.active.includeLinkedAccounts = false;
  libraryTabs.active.linkedAccountFilter = "all";
  renderGrid();
  showToast("Vínculos da pasta atualizados", "success");
}

async function editFolderLayout(folder) {
  const layout = folder.grid?.layout || "";
  const aspect = folder.grid?.aspect || "";
  const appearance = artistAppearance(folder.artistAppearance);
  const changesPromise = openFieldsDialog({
    title: `Aparência: ${folder.name}`,
    fields: [
      {
        name: "subfolderLayout",
        label: "Experiência da pasta",
        type: "select",
        value: ["artists", "manga", "standard"].includes(folder.subfolderLayout)
          ? folder.subfolderLayout : "",
        options: [
          { value: "", label: "Herdar da pasta pai" },
          { value: "artists", label: "Artistas · catálogo nesta pasta" },
          { value: "manga", label: "Estante de mangás" },
          { value: "standard", label: "Pasta convencional" },
        ],
      },
      {
        name: "artLayout",
        label: "Layout padrão da galeria",
        type: "select",
        value: appearance.layout,
        options: [
          { value: "justified", label: "Linhas justificadas" },
          { value: "masonry", label: "Masonry" },
          { value: "grid", label: "Grade uniforme" },
        ],
      },
      {
        name: "artDescription",
        label: "Descrição da pasta (opcional)",
        type: "textarea",
        rows: 2,
        maxlength: 320,
        value: appearance.description,
      },
      {
        name: "artBanner",
        label: "Usar a capa da pasta como banner",
        type: "checkbox",
        value: appearance.banner,
      },
      {
        name: "layout",
        label: "Layout da vista Arquivos",
        type: "select",
        value: layout,
        options: [
          { value: "", label: "Herdar do escopo" },
          { value: "grid", label: "Grade" },
          { value: "masonry", label: "Masonry" },
          { value: "timeline", label: "Linha do tempo" },
        ],
      },
      {
        name: "aspect",
        label: "Proporção das miniaturas dos arquivos",
        type: "select",
        value: aspect,
        options: [
          { value: "", label: "Herdar do escopo" },
          { value: "square", label: "Quadrada" },
          { value: "original", label: "Original" },
          { value: "portrait", label: "4:5" },
        ],
      },
      {
        name: "clear",
        label: "Restaurar aparência dos arquivos do escopo",
        type: "checkbox",
        value: false,
      },
    ],
  });
  const templateField = formModalBody.querySelector('[data-field="subfolderLayout"]');
  const inherited = folderTemplate(folder.parentId, getFolder).template;
  const syncFields = () => {
    const selected = templateField.value || inherited;
    for (const name of ["artLayout", "artDescription", "artBanner"]) {
      const field = formModalBody.querySelector('[data-field="' + name + '"]');
      const label = field.closest("label");
      label.classList.toggle("folder-appearance-field-hidden",
        selected !== "artists" || (name === "artLayout" && templateField.value === "artists"));
    }
  };
  templateField.onchange = syncFields;
  syncFields();
  const values = await changesPromise;
  if (!values) return;

  const changes = { subfolderLayout: values.subfolderLayout || null };
  if ((values.subfolderLayout || inherited) === "artists") {
    changes.artistAppearance = {
      ...getFolder(folder.id)?.artistAppearance,
      ...artistAppearance({
        layout: values.artLayout, description: values.artDescription, banner: values.artBanner,
      }),
    };
    if (navState.folderId === folder.id && values.artLayout !== appearance.layout &&
        libraryTabs.active.artistView !== "files") {
      libraryTabs.active.artistView = "";
      persistNavigationMemory();
    }
  }
  if (values.clear) {
    changes.grid = null;
  } else if (values.layout !== layout || values.aspect !== aspect) {
    const grid = { ...getFolder(folder.id)?.grid };
    for (const [key, previous] of Object.entries({ layout, aspect })) {
      if (values[key] === previous) continue;
      if (values[key]) grid[key] = values[key];
      else delete grid[key];
    }
    changes.grid = Object.keys(grid).length ? grid : null;
  }
  await updateDoc(doc(db, "vault_folders", folder.id), changes);
}

// ??? Sidebar folder list ??????????????????????????????????
function normalizeFolderId(folderId) {
  return folderId || ROOT_ID;
}

function toLocalFolderId(folderId) {
  return normalizeFolderId(folderId) === ROOT_ID ? null : folderId;
}

function rebuildFolderIndexes() {
  automaticFolderCovers = null;
  folderById = new Map(folders.map((folder) => [folder.id, folder]));
  folderChildrenByParent = new Map();
  folders.forEach((folder) => {
    const parentId = normalizeFolderId(folder.parentId);
    const children = folderChildrenByParent.get(parentId) || [];
    children.push(folder);
    folderChildrenByParent.set(parentId, children);
  });
  folderChildrenByParent.forEach((children) => {
    children.sort((a, b) =>
      (a.name || "").localeCompare(b.name || "", "pt-BR"),
    );
  });
  rebuildDescendantFolderCounts();
  rebuildDescendantFileCounts();
}

function rebuildFileIndexes() {
  automaticFolderCovers = null;
  fileById = new Map(files.map((file) => [file.id, file]));
  activeFileCountByFolder = new Map();
  activeFilesByFolder = new Map();
  duplicateFileIds = new Set();
  const duplicateGroups = new Map();

  files.forEach((file) => {
    if (!isActiveFile(file)) return;
    const folderId = normalizeFolderId(file.folderId);
    const siblings = activeFilesByFolder.get(folderId) || [];
    siblings.push(file);
    activeFilesByFolder.set(folderId, siblings);
    if (!matchesAccountView(file)) return;
    activeFileCountByFolder.set(
      folderId,
      (activeFileCountByFolder.get(folderId) || 0) + 1,
    );
    const duplicateKey = file.contentHash
      ? `hash:${file.contentHash}`
      : `meta:${(file.name || "").toLowerCase()}|${file.size || 0}|${file.fileType || ""}`;
    const group = duplicateGroups.get(duplicateKey) || [];
    group.push(file.id);
    duplicateGroups.set(duplicateKey, group);
  });

  duplicateGroups.forEach((group) => {
    if (group.length > 1) group.forEach((id) => duplicateFileIds.add(id));
  });
  rebuildDescendantFileCounts();
}

function rebuildDescendantFileCounts() {
  descendantFileCountByFolder = new Map();
  const visit = (folderId, lineage = new Set()) => {
    if (descendantFileCountByFolder.has(folderId))
      return descendantFileCountByFolder.get(folderId);
    if (lineage.has(folderId)) return 0;
    const nextLineage = new Set(lineage);
    nextLineage.add(folderId);
    let total = activeFileCountByFolder.get(folderId) || 0;
    (folderChildrenByParent.get(folderId) || []).forEach((child) => {
      total += visit(child.id, nextLineage);
    });
    descendantFileCountByFolder.set(folderId, total);
    return total;
  };
  folders.forEach((folder) => visit(folder.id));
}

function rebuildDescendantFolderCounts() {
  descendantFolderCountByFolder = new Map();
  const visit = (folderId, lineage = new Set()) => {
    if (descendantFolderCountByFolder.has(folderId))
      return descendantFolderCountByFolder.get(folderId);
    if (lineage.has(folderId)) return 0;
    const nextLineage = new Set(lineage);
    nextLineage.add(folderId);
    let total = 0;
    (folderChildrenByParent.get(folderId) || []).forEach((child) => {
      total += 1 + visit(child.id, nextLineage);
    });
    descendantFolderCountByFolder.set(folderId, total);
    return total;
  };
  folders.forEach((folder) => visit(folder.id));
}

function getFolder(folderId) {
  return folderById.get(folderId) || null;
}

function isLibraryFolderAvailable(folderId) {
  const folder = getFolder(folderId);
  return folderId === ROOT_ID || (!!folder && matchesAccountView(folder));
}

function reconcileLibraryTabs(previousFolders = folderById) {
  const moved = libraryTabs.reconcile(isLibraryFolderAvailable, (folderId) => {
    const visited = new Set([folderId]);
    let parentId = previousFolders.get(folderId)?.parentId;
    while (parentId && !visited.has(parentId)) {
      if (isLibraryFolderAvailable(parentId)) return parentId;
      visited.add(parentId);
      parentId = previousFolders.get(parentId)?.parentId;
    }
    return ROOT_ID;
  });
  if (moved) showToast(moved === 1
    ? "A pasta de uma aba não está disponível. A aba foi aberta em um diretório acessível."
    : "Há pastas indisponíveis. As abas foram abertas em diretórios acessíveis.");
  persistNavigationMemory();
}

function getFolderChildren(parentId = ROOT_ID) {
  return (folderChildrenByParent.get(normalizeFolderId(parentId)) || []).filter(
    matchesAccountView,
  );
}

function recordAccountSlot(record) {
  const explicit = String(record?.accountSlot || "").toLowerCase();
  if (isDriveAccountSlot(explicit)) return explicit;
  const parentSlot = record?.folderId
    ? String(getFolder(record.folderId)?.accountSlot || "").toLowerCase()
    : "";
  return isDriveAccountSlot(parentSlot) ? parentSlot : "legacy";
}

function matchesAccountView(record) {
  if (
    record &&
    !record.fileType &&
    record.linkedAccountIds?.includes(activeAccountView)
  )
    return true;
  return (
    activeAccountView === "all" ||
    recordAccountSlot(record) === activeAccountView
  );
}

function accountBadge(record) {
  const slot = recordAccountSlot(record);
  return slot === "legacy"
    ? "LEG"
    : accountIdentities[slot]?.initials?.slice(0, 4) || slotTag(slot);
}

function getFolderPath(folderId = navState.folderId) {
  const normalizedId = normalizeFolderId(folderId);
  if (normalizedId === ROOT_ID) return [];

  const path = [];
  const seen = new Set();
  let cursor = getFolder(normalizedId);

  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    path.unshift({ id: cursor.id, name: cursor.name || "Pasta" });
    cursor = cursor.parentId ? getFolder(cursor.parentId) : null;
  }

  return path;
}

function syncLegacyFolderPath() {
  return getFolderPath(navState.folderId);
}

function expandFolderPath(folderId = navState.folderId, options = {}) {
  navState.expandedFolders.add(ROOT_ID);
  const { includeCurrent = true } = options;
  const path = getFolderPath(folderId);
  const segments = includeCurrent ? path : path.slice(0, -1);
  segments.forEach((seg) => navState.expandedFolders.add(seg.id));
}

function toggleFolderExpanded(folderId) {
  if (navState.expandedFolders.has(folderId))
    navState.expandedFolders.delete(folderId);
  else navState.expandedFolders.add(folderId);
  renderFolderList();
}

function renderFolderList() {
  while (folderList.children.length > 1)
    folderList.removeChild(folderList.lastChild);

  expandFolderPath(navState.folderId, { includeCurrent: false });
  getFolderChildren(ROOT_ID).forEach((folder) =>
    renderFolderTreeNode(folder, 0),
  );
  folderList.firstElementChild.classList.toggle(
    "active",
    navState.folderId === ROOT_ID,
  );
  renderPinnedFolders();
  renderFolderBreadcrumb();
}

function persistPinnedFolders() {
  localStorage.setItem(
    PINNED_FOLDERS_KEY,
    JSON.stringify([...pinnedFolderIds]),
  );
}

function visiblePinnedFolders() {
  return [...pinnedFolderIds]
    .map((id) => getFolder(id))
    .filter((folder) => folder && !folder.privateVault && !folder.deletedAt && matchesAccountView(folder));
}

function renderPinnedFolders() {
  if (!pinnedFoldersSection || !pinnedFolderList) return;
  const pinned = visiblePinnedFolders();
  pinnedFoldersSection.hidden = pinned.length === 0;
  pinnedFolderList.innerHTML = pinned
    .map(
      (
        folder,
      ) => `<button class="pinned-folder-item${navState.folderId === folder.id ? " active" : ""}" type="button" data-pinned-folder="${esc(folder.id)}" title="Abrir ${esc(folder.name)}">
        <span class="pinned-folder-icon">${icon("Folder")}</span>
        <span>${esc(folder.name)}</span>
        <span class="pinned-folder-star" aria-hidden="true">${icon("Star")}</span>
      </button>`,
    )
    .join("");
  pinnedFolderList
    .querySelectorAll("[data-pinned-folder]")
    .forEach((button) => {
      const folderId = button.dataset.pinnedFolder;
      button.onclick = () => dispatchNavigation("open", { folderId });
      attachFolderInteractions(button, folderId);
    });
}

function togglePinnedFolder(folder) {
  if (!folder) return;
  const willPin = !pinnedFolderIds.has(folder.id);
  if (willPin) pinnedFolderIds.add(folder.id);
  else pinnedFolderIds.delete(folder.id);
  persistPinnedFolders();
  renderFolderList();
  showToast(
    willPin ? "Pasta fixada na barra lateral" : "Pasta removida das fixadas",
    "success",
  );
}

function renderFolderTreeNode(folder, depth) {
  const children = getFolderChildren(folder.id);
  const hasChildren = children.length > 0;
  const isExpanded = navState.expandedFolders.has(folder.id);
  const li = document.createElement("li");
  li.className =
    "folder-item tree-folder-item" +
    (navState.folderId === folder.id ? " active" : "") +
    (pinnedFolderIds.has(folder.id) ? " is-pinned" : "");
  li.style.setProperty("--folder-depth", depth);
  li.innerHTML = `
    <button class="folder-expander ${hasChildren ? "" : "empty"}" aria-expanded="${isExpanded}" title="${hasChildren ? "Expandir/Recolher" : ""}">
      ${hasChildren ? icon(isExpanded ? "ChevronDown" : "ChevronRight") : ""}
    </button>
    <span class="folder-icon">${icon("Folder")}</span>
    <span class="account-badge folder-account-badge">${accountBadge(folder)}</span>
    <button type="button" class="folder-name" title="${esc(folder.name)}">${esc(folder.name)}</button>
    <button class="folder-pin${pinnedFolderIds.has(folder.id) ? " active" : ""}" type="button" title="${pinnedFolderIds.has(folder.id) ? "Desafixar pasta" : "Fixar pasta"}" aria-label="${pinnedFolderIds.has(folder.id) ? "Desafixar" : "Fixar"} ${esc(folder.name)}" aria-pressed="${pinnedFolderIds.has(folder.id)}">${icon("Star")}</button>
    <button class="folder-rename" title="Renomear pasta">Renomear</button>
    <button class="folder-delete" title="Excluir pasta">${icon("X")}</button>`;

  li.querySelector(".folder-expander").onclick = (e) => {
    e.stopPropagation();
    if (hasChildren) toggleFolderExpanded(folder.id);
  };
  li.querySelector(".folder-rename").onclick = (e) => {
    e.stopPropagation();
    renameFolder(folder);
  };
  li.querySelector(".folder-pin").onclick = (e) => {
    e.stopPropagation();
    togglePinnedFolder(folder);
  };
  li.querySelector(".folder-delete").onclick = (e) => {
    e.stopPropagation();
    deleteFolder(folder.id, folder.name);
  };
  li.onclick = () => {
    if (navState.folderId === folder.id) return;
    dispatchNavigation("open", { folderId: folder.id });
  };
  attachFolderInteractions(li, folder.id);
  folderList.appendChild(li);

  if (hasChildren && isExpanded) {
    children.forEach((child) => renderFolderTreeNode(child, depth + 1));
  }
}

// ??? Folder breadcrumb (sidebar) ?????????????????????????
function populateFolderFilter() {
  if (!advFolderSelect) return;
  const current = advFolderSelect.value;
  const opts = [
    '<option value="">Todas as pastas</option>',
    '<option value="root">Raiz</option>',
  ];
  folders.filter(matchesAccountView).forEach((folder) => {
    opts.push(
      `<option value="${folder.id}">${esc(getFolderPathLabel(folder.id) || folder.name)}</option>`,
    );
  });
  advFolderSelect.innerHTML = opts.join("");
  advFolderSelect.value = [...advFolderSelect.options].some(
    (o) => o.value === current,
  )
    ? current
    : "";
}
function renderFolderBreadcrumb() {
  const bc = $("folderBreadcrumb");
  if (!bc) return;
  const path = syncLegacyFolderPath();
  if (path.length === 0) {
    bc.innerHTML = "";
    return;
  }
  bc.innerHTML = path
    .map((seg, i) => {
      const isLast = i === path.length - 1;
      return isLast
        ? `<span class="fbc-seg active">${esc(seg.name)}</span>`
        : `<button type="button" class="fbc-seg" data-idx="${i}">${esc(seg.name)}</button><span class="fbc-sep">></span>`;
    })
    .join("");
  bc.querySelectorAll(".fbc-seg[data-idx]").forEach((el) => {
    el.onclick = () => {
      const idx = parseInt(el.dataset.idx);
      const seg = path[idx];
      dispatchNavigation("open", { folderId: seg.id });
    };
  });
}

// ??? Navigate ?????????????????????????????????????????????
const NAV_COMMANDS = {
  open: ({ folderId }) => setCurrentFolder(folderId),
  root: () => setCurrentFolder(ROOT_ID),
  up: () => setCurrentFolder(getParentFolderId(navState.folderId)),
  back: () => travelLibraryTab("back"),
  forward: () => travelLibraryTab("forward"),
  toggle: ({ folderId }) => toggleFolderExpanded(folderId),
};

function dispatchNavigation(command, payload = {}) {
  const action = NAV_COMMANDS[command] || (() => {});
  action(payload);
}

function getParentFolderId(folderId) {
  if (normalizeFolderId(folderId) === ROOT_ID) return ROOT_ID;
  return getFolder(folderId)?.parentId || ROOT_ID;
}

function syncSectionUI() {
  const isHome = navState.section === "home";
  const leavingFiles = document.body.dataset.section === "files" && navState.section !== "files";
  if (leavingFiles) {
    libraryPaneView?.capture();
    libraryTabBar?.closeMenu();
  }
  $("libraryTabBar").hidden = navState.section !== "files";
  if (document.body.dataset.section === "vault" && navState.section !== "vault")
    privateVaultUI?.lock();
  document.body.dataset.section = navState.section;
  if (leavingFiles) persistNavigationMemory();
  dashboard.hidden = !isHome;
  filesWorkspace.hidden = navState.section !== "files";
  $("privateWorkspace").hidden = navState.section !== "vault";
  $("navPrivate").classList.toggle("active", navState.section === "vault");
  $("navPrivate").setAttribute(
    "aria-current",
    navState.section === "vault" ? "page" : "false",
  );
  $("muralWorkspace").hidden = navState.section !== "mural";
  $("navMural").classList.toggle("active", navState.section === "mural");
  $("navMural").setAttribute(
    "aria-current",
    navState.section === "mural" ? "page" : "false",
  );
  $("wallpaperWorkspace").hidden = navState.section !== "wallpaper";
  $("navWallpaper").classList.toggle(
    "active",
    navState.section === "wallpaper",
  );
  $("navWallpaper").setAttribute(
    "aria-current",
    navState.section === "wallpaper" ? "page" : "false",
  );
  dashboard.setAttribute("aria-hidden", isHome ? "false" : "true");
  filesWorkspace.setAttribute(
    "aria-hidden",
    filesWorkspace.hidden ? "true" : "false",
  );
  navHome?.classList.toggle("active", isHome);
  navFiles?.classList.toggle("active", navState.section === "files");
  navHome?.setAttribute("aria-current", isHome ? "page" : "false");
  navFiles?.setAttribute(
    "aria-current",
    navState.section === "files" ? "page" : "false",
  );
}

function openHomeSection() {
  libraryTabs.active.selectMode = false;
  libraryTabs.active.selectedIds.clear();
  $("viewSelect").classList.remove("active");
  updateBulkBar();
  navState.section = "home";
  syncSectionUI();
  renderBreadcrumb();
  scheduleDashboardUpdate();
  renderGrid();
}

function openFilesSection(options = {}) {
  const { render = true, refreshNavigation = true } = options;
  navState.section = "files";
  syncSectionUI();
  if (refreshNavigation) {
    renderBreadcrumb();
    renderFolderList();
  }
  if (render) renderGrid();
}

function openLibraryView(options = {}) {
  const {
    folderId = navState.folderId,
    contentScope = navState.contentScope,
    viewMode = navState.viewMode,
    resetAdvancedFilters = false,
  } = options;
  if (resetAdvancedFilters) {
    advancedFilters = { folderId: "", priority: "", dateFrom: "", dateTo: "" };
    advFolderSelect.value = "";
    advPrioritySelect.value = "";
    advDateFrom.value = "";
    advDateTo.value = "";
  }
  navState.section = "files";
  if (normalizeFolderId(folderId) !== navState.folderId) {
    libraryPaneView?.capture();
    libraryTabs.navigate(normalizeFolderId(folderId));
  }
  navState.contentScope = contentScope;
  navState.viewMode = VIEW_BUTTONS[viewMode] ? viewMode : "grid";
  libraryTabs.active.selectMode = false;
  libraryTabs.active.selectedIds.clear();
  $("viewSelect").classList.remove("active");
  syncSectionUI();
  expandFolderPath(navState.folderId);
  setActiveFilterChip(navState.contentScope);
  setViewButtonState(navState.viewMode);
  updateBulkBar();
  renderBreadcrumb();
  renderFolderList();
  renderGrid();
  persistNavigationMemory();
}

function refreshLibraryNavigation() {
  expandFolderPath(navState.folderId);
  renderBreadcrumb();
  renderFolderList();
}

function setCurrentFolder(folderId) {
  folderId = normalizeFolderId(folderId);
  if (!isLibraryFolderAvailable(folderId)) {
    showToast("Esta pasta não está disponível.", "error");
    return;
  }
  libraryPaneView?.capture();
  const previousPane = libraryPaneView?.get(libraryTabs.active.id)?.element;
  const restoreFocus = previousPane?.contains(document.activeElement);
  libraryTabs.navigate(folderId);
  libraryTabs.active.includeLinkedAccounts = false;
  libraryTabs.active.linkedAccountFilter = "all";
  libraryTabs.active.selectedIds.clear();
  navState.section = "files";
  syncSectionUI();
  refreshLibraryNavigation();
  renderGrid();
  if (restoreFocus) previousPane.focus({ preventScroll: true });
  sidebar.classList.remove("mobile-open");
  persistNavigationMemory();
}

function travelLibraryTab(direction) {
  libraryPaneView?.capture();
  if (!libraryTabs.travel(direction)) return;
  refreshLibraryNavigation();
  renderGrid();
  persistNavigationMemory();
}

function describeLibraryLocation(folderId) {
  const folder = getFolder(folderId);
  const segments = [{ id: ROOT_ID, name: "Biblioteca" }, ...getFolderPath(folderId)];
  return {
    title: folder?.name || "Biblioteca",
    iconName: folder ? "Folder" : "Library",
    path: segments.map(({ name }) => name).join(" / "),
    segments,
  };
}

function changeLibraryTab(command, id = libraryTabs.active.id, { focus = false } = {}) {
  id ||= libraryTabs.active.id;
  if (command === "activate" && id === libraryTabs.active.id) {
    if (focus) libraryTabBar.focusActive();
    return;
  }
  libraryPaneView.capture();
  const operations = {
    activate: () => libraryTabs.activate(id),
    new: () => libraryTabs.open(),
    duplicate: () => libraryTabs.duplicate(id),
    close: () => libraryTabs.close(id),
    others: () => libraryTabs.close(id, "others"),
    right: () => libraryTabs.close(id, "right"),
    reopen: () => libraryTabs.reopen(),
    next: () => libraryTabs.cycle(1),
    previous: () => libraryTabs.cycle(-1),
    split: () => { libraryTabs.toggleSplit(); return true; },
  };
  const target = libraryTabs.tabs[Number(command) - 1];
  const changed = operations[command] ? operations[command]()
    : libraryTabs.activate((command === "9" ? libraryTabs.tabs.at(-1) : target)?.id);
  if (changed) {
    closeActionMenus();
    refreshLibraryNavigation();
    renderGrid({ preservePanes: true });
    persistNavigationMemory();
  }
  if (focus) libraryTabBar.focusActive();
}

function openDirectoryTab(folderId) {
  if (!isLibraryFolderAvailable(folderId)) {
    showToast("Esta pasta não está disponível.", "error");
    return;
  }
  libraryPaneView.capture();
  libraryTabs.open(folderId);
  navState.section = "files";
  syncSectionUI();
  sidebar.classList.remove("mobile-open");
  refreshLibraryNavigation();
  renderGrid({ preservePanes: true });
  persistNavigationMemory();
  libraryTabBar.focusActive();
}

function reorderLibraryTab(id, targetId, after, focus) {
  if (!libraryTabs.reorder(id, targetId, after)) return;
  libraryTabBar.render();
  persistNavigationMemory();
  if (focus) libraryTabBar.focusActive();
}

function navigateFolder(folderId) {
  dispatchNavigation("open", { folderId });
}

function renderBreadcrumb() {
  if (navState.section === "wallpaper") {
    breadcrumb.textContent = "Wallpapers";
    return;
  }
  if (navState.section === "mural") {
    breadcrumb.textContent = "Mural";
    return;
  }
  if (navState.section === "home") {
    breadcrumb.innerHTML = `<span>Início</span>`;
    return;
  }
  const path = syncLegacyFolderPath();
  if (navState.folderId === ROOT_ID) {
    breadcrumb.innerHTML = `<span>Biblioteca</span>`;
    return;
  }
  let html = `<button type="button" class="bc-link" data-folder="root">Biblioteca</button>`;
  path.forEach((seg, i) => {
    html += `<span class="bc-sep"> > </span>`;
    if (i < path.length - 1) {
      html += `<button type="button" class="bc-link" data-folder="${seg.id}" data-idx="${i}">${esc(seg.name)}</button>`;
    } else {
      html += `<span>${esc(seg.name)}</span>`;
    }
  });
  breadcrumb.innerHTML = html;
  breadcrumb.querySelectorAll(".bc-link").forEach((el) => {
    el.onclick = () => {
      if (el.dataset.folder === "root") {
        dispatchNavigation("root");
      } else {
        const idx = parseInt(el.dataset.idx);
        dispatchNavigation("open", { folderId: path[idx].id });
      }
    };
  });
}

// ??? Grid ?????????????????????????????????????????????????
const CONTENT_STRATEGIES = {
  duplicates: getDuplicateFiles,
  screenshots: () => files.filter((file) => isActiveFile(file) && file.isScreenshot),
  trash: () => files.filter((file) => file.deletedAt),
  recent: () => files.filter(isActiveFile),
  untagged: () => files.filter((file) => isActiveFile(file) && normalizeTags(file.tags).length === 0),
  largeVideos: () => files.filter((file) => isActiveFile(file) &&
    file.fileType === "video" && (file.size || 0) > 100 * 1024 * 1024),
  important: () => files.filter((file) => isActiveFile(file) &&
    ["important", "critical"].includes(file.priority)),
  favorites: () => files.filter((file) => file.favorite && isActiveFile(file)),
};

function updateLibraryWorkspaceHeader(visibleFiles, directFiles) {
  const isRoot = navState.folderId === ROOT_ID;
  const folder = isRoot ? null : getFolder(navState.folderId);
  const children = getFolderChildren(navState.folderId);
  const directFolders = children.length;
  const artistContext = artistViewFor(libraryTabs.active);
  const artistFolder = artistContext?.template === "artists";
  const artistPresentation = artistFolder && !artistContext.files;
  const catalogWithoutImages = artistPresentation && artistContext.role === "artist-catalog" && !visibleFiles;
  filesWorkspace.classList.toggle("artist-presentation", artistPresentation);
  filesWorkspace.classList.toggle("artist-catalog-without-images", catalogWithoutImages);
  $("editCurrentFolderAppearance").hidden = isRoot || !folder;
  $("artistViewControls").hidden = !artistFolder;
  $("artistLayoutControl").hidden = !artistPresentation || catalogWithoutImages;
  $("artistToggleFiles").textContent = artistPresentation ? "Arquivos"
    : artistContext?.role === "artist-catalog" ? "Catálogo" : "Galeria";
  if (artistContext) $("artistLayoutSelect").value = artistContext.layout;
  const scopeTitle = {
    favorites: "Favoritos",
    recent: "Recentes",
    trash: "Lixeira",
    duplicates: "Duplicados",
    important: "Importantes",
    screenshots: "Capturas",
    image: "Fotos",
    video: "Vídeos",
    document: "Documentos",
    untagged: "Sem etiquetas",
    largeVideos: "Vídeos grandes",
    media: "Fotos e vídeos",
  }[navState.contentScope];
  const selectedTagNames = getTagCatalog()
    .filter((tag) => activeSearchTags.has(tag.key))
    .map((tag) => tag.name);
  if (currentFolderTitle)
    currentFolderTitle.textContent = currentSearch
      ? "Busca por “" + currentSearch + "”"
      : selectedTagNames.length
        ? `Etiqueta${selectedTagNames.length > 1 ? "s" : ""}: ${selectedTagNames.join(", ")}`
        : scopeTitle ||
          (isRoot ? "Biblioteca" : folder?.name || "Pasta");
  if (currentFolderMeta) {
    const fileText = `${directFiles} arquivo${directFiles === 1 ? "" : "s"}`;
    const folderText = `${directFolders} subpasta${directFolders === 1 ? "" : "s"}`;
    currentFolderMeta.textContent = artistPresentation
      ? artistContext.role === "artist-catalog"
        ? [artistCatalogSummary(children), directFiles ? fileText : ""].filter(Boolean).join(" · ")
        : [visibleFiles ? String(visibleFiles) + (visibleFiles === 1 ? " obra" : " obras") : "",
          directFolders ? String(directFolders) + (directFolders === 1 ? " coleção" : " coleções") : ""].filter(Boolean).join(" · ")
      : isRoot
      ? `${fileText} · ${activeAccountView === "all" ? "Todas as contas" : accountLabel(activeAccountView, false)}`
      : `${fileText} · ${folderText} nesta pasta.`;
  }
  if (createSubfolderLabel)
    createSubfolderLabel.textContent = isRoot ? "Nova pasta" : "Nova subpasta";
  if (createSubfolderBtn) createSubfolderBtn.hidden = false;
  renderLinkedFolderControls(folder);
  createSubfolderBtn?.setAttribute(
    "aria-label",
    isRoot ? "Criar nova pasta" : "Criar subpasta nesta pasta",
  );
  createSubfolderBtn?.setAttribute(
    "title",
    isRoot ? "Criar nova pasta" : "Criar subpasta",
  );
}

function shouldShowFolderChildren(tab) {
  return tab.viewMode !== "folders" && tab.contentScope === "all" &&
    !Object.values(advancedFilters).some(Boolean);
}

const learnedArtworkRatios = new Map();

function artistViewFor(tab, context = folderTemplate(tab.folderId, getFolder)) {
  if (context.template !== "artists" || tab.contentScope !== "all" ||
      currentSearch || activeSearchTags.size || minimumRating ||
      Object.values(advancedFilters).some(Boolean)) return null;
  const appearance = artistAppearance(getFolder(tab.folderId)?.artistAppearance);
  return {
    ...context,
    ...appearance,
    files: tab.artistView === "files",
    layout: tab.artistView && tab.artistView !== "files"
      ? artistLayout(tab.artistView) : appearance.layout,
  };
}

function renderArtistIntro(pane, folder, artist) {
  const intro = pane.artistIntro;
  intro.replaceChildren();
  intro.hidden = true;
  if (!artist || !folder || (!artist.banner && !artist.description)) return;
  if (artist.banner) {
    const { coverUrl, driveCover } = resolveFolderCover(folder);
    if (coverUrl && (!driveCover || driveManager?.isConnected(recordAccountSlot(driveCover)))) {
      const banner = document.createElement("div");
      banner.className = "artist-banner";
      banner.setAttribute("aria-hidden", "true");
      const image = document.createElement("img");
      image.src = coverUrl;
      image.alt = "";
      image.loading = "lazy";
      if (driveCover) image.dataset.driveFileId = driveCover.id;
      banner.append(image);
      intro.append(banner);
      hydrateDriveThumbnails(banner);
    }
  }
  if (artist.description) {
    const description = document.createElement("p");
    description.textContent = artist.description;
    intro.append(description);
  }
  intro.hidden = !intro.childElementCount;
}

const MANGA_SHELF_PAGE_SIZE = 25;

function paginateMangaShelf(pane, tab, grid, folders) {
  const pageCount = Math.max(1, Math.ceil(folders.length / MANGA_SHELF_PAGE_SIZE));
  const page = Math.min(tab.shelfPage, pageCount);
  pane.shelfPage = page;
  pane.shelfPageCount = pageCount;
  pane.shelfPagination.hidden = pageCount === 1;
  if (pageCount > 1) {
    if (grid.nextElementSibling !== pane.shelfPagination) grid.after(pane.shelfPagination);
    pane.shelfFirst.disabled = page === 1;
    pane.shelfPrevious.disabled = page === 1;
    pane.shelfNext.disabled = page === pageCount;
    pane.shelfLast.disabled = page === pageCount;
    const status = `Página ${page} de ${pageCount}`;
    if (pane.shelfPageStatus.textContent !== status) pane.shelfPageStatus.textContent = status;
  }
  const start = (page - 1) * MANGA_SHELF_PAGE_SIZE;
  return folders.slice(start, start + MANGA_SHELF_PAGE_SIZE);
}

function changeMangaShelfPage(tab, page) {
  tab.shelfPage = page;
  tab.scrollTop = 0;
  renderGrid({ preservePanes: true, refreshTabId: tab.id });
  libraryPaneView?.get(tab.id)?.element.focus({ preventScroll: true });
  persistNavigationMemory();
}

function artistCatalogSummary(children) {
  const artists = children.filter((folder) => folderTemplate(folder.id, getFolder).role === "artist-gallery").length;
  const other = children.length - artists;
  return [artists ? artists + (artists === 1 ? " artista" : " artistas") : "",
    other ? other + (other === 1 ? " pasta" : " pastas") : ""].filter(Boolean).join(" · ");
}

function renderFolderChildrenSection(pane, children, total, mangaShelf, role) {
  pane.folders.hidden = total === 0;
  pane.folderCount.textContent = String(total);
  pane.folderGrid.classList.toggle("manga-shelf", mangaShelf);
  pane.folderGrid.classList.toggle("artist-catalog", role === "artist-catalog");
  pane.folderGrid.classList.toggle("artist-collections", !!role && role !== "artist-catalog");
  const catalog = role === "artist-catalog";
  const otherTemplates = catalog && children.some((folder) =>
    folderTemplate(folder.id, getFolder).role !== "artist-gallery");
  pane.folderLabel.textContent = catalog ? otherTemplates ? "Artistas e pastas" : "Artistas"
    : role ? "Coleções" : "Pastas";
  pane.folderGrid.replaceChildren(...children.map((folder) => {
    const card = makeFolderCard(folder, role ? null : countFilesInFolder(folder.id), mangaShelf);
    if (catalog) {
      const child = folderTemplate(folder.id, getFolder);
      if (child.role !== "artist-gallery") {
        const detail = document.createElement("span");
        detail.className = "artist-folder-kind";
        detail.textContent = child.template === "manga" ? "Estante de mangás"
          : child.template === "artists" ? "Catálogo de artistas" : "Pasta";
        card.querySelector(".folder-card-main").append(detail);
      }
    }
    return card;
  }));
  hydrateDriveThumbnails(pane.folderGrid);
}

function renderGrid({ preservePanes = false, refreshTabId } = {}) {
  renderDashboardVisibility();
  const scopeGrid = applyScopeAppearance();
  if (navState.section !== "files") {
    libraryPaneView?.sync([], null);
    updateContextualActions();
    updateViewA11y();
    return;
  }
  libraryTabBar?.render();
  const tab = libraryTabs.active;
  const restoreScroll = libraryPaneView?.sync(libraryTabs.visible, tab.id, (pane, state) =>
    renderLibraryPane(pane, state, scopeGrid), { preserve: preservePanes, refreshTabId });
  const pane = libraryPaneView?.get(tab.id);
  const contentFiles = pane?.files || getContentFiles(tab);
  if (!lightbox.classList.contains("active"))
    lightboxFiles = tab.viewMode === "folders" && !pane?.element.dataset.artistRole ? [] : contentFiles;
  updateLibraryWorkspaceHeader(contentFiles.length, pane?.contentFileCount ?? contentFiles.length);
  setActiveFilterChip(tab.contentScope);
  setViewButtonState(tab.viewMode);
  sortSelect.value = tab.sort;
  $("viewDensity").classList.toggle("active", tab.compact);
  $("viewSelect").classList.toggle("active", tab.selectMode);
  $("libraryBack").disabled = !tab.back.length;
  $("libraryForward").disabled = !tab.forward.length;
  updateBulkBar();
  updateContextualActions();
  updateViewA11y();
  restoreScroll?.();
}

function renderLibraryPane(pane, tab, scopeGrid) {
  const context = folderTemplate(tab.folderId, getFolder);
  const artistView = artistViewFor(tab, context);
  const artist = artistView?.files ? null : artistView;
  const mangaShelf = context.role === "manga-shelf";
  const isFoldersView = !artist && tab.viewMode === "folders";
  const isArtistCatalog = artist?.role === "artist-catalog";
  const showFolders = artist || isFoldersView || shouldShowFolderChildren(tab);
  if (artist) pane.element.dataset.artistRole = artist.role;
  else delete pane.element.dataset.artistRole;
  renderArtistIntro(pane, getFolder(tab.folderId), artist);
  const folders = showFolders ? getFolderChildren(tab.folderId).filter(folderMatchesSearch) : [];
  const paginate = mangaShelf && showFolders;
  if (!paginate) pane.shelfPagination.hidden = true;
  const visibleFolders = paginate
    ? paginateMangaShelf(pane, tab, isFoldersView ? pane.grid : pane.folderGrid, folders)
    : folders;
  renderFolderChildrenSection(pane, isFoldersView ? [] : visibleFolders,
    isFoldersView ? 0 : folders.length, mangaShelf, artist?.role);
  const fileGrid = pane.grid;
  applyGridAppearance(fileGrid, tab, scopeGrid);
  fileGrid.replaceChildren();
  fileGrid.className = artist ? "grid catalog-grid artist-gallery" : getGridClassName(tab);
  pane.dispose = null;
  const filesHere = getContentFiles(tab);
  pane.contentFileCount = filesHere.length;
  pane.files = artist ? filesHere.filter((file) => file.fileType === "image") : filesHere;
  if (artist) {
    fileGrid.dataset.layout = artist.layout;
    fileGrid.dataset.aspect = artist.layout === "grid" ? "square" : "original";
    fileGrid.dataset.density = "";
    fileGrid.style.setProperty("--catalog-gap", "6px");
  }

  fileGrid.classList.toggle("manga-shelf", isFoldersView && mangaShelf);
  const items = isFoldersView ? visibleFolders : pane.files;
  const renderCard = isFoldersView
    ? (folder) => makeFolderCard(folder, countFilesInFolder(folder.id), mangaShelf)
    : (file) => makeFileCard(file, tab, !!artist);
  if (artist?.layout === "justified" && items.length) {
    pane.dispose = mountJustifiedGallery(fileGrid, items, {
      viewport: libraryTabs.split ? pane.element : $("content"),
      renderCard,
      hydrate: hydrateDriveThumbnails,
      learned: learnedArtworkRatios,
    });
  }
  if (items.length > 180 && (artist || tab.viewMode === "grid") && fileGrid.dataset.layout === "grid") {
    pane.dispose = mountVirtualCatalog(fileGrid, items, renderCard, hydrateDriveThumbnails);
  }
  if (!pane.dispose) {
    const visibleItems = isFoldersView && paginate ? items : items.slice(0, tab.visibleLimit);
    const timeline = !artist && (tab.viewMode === "timeline" ||
      (tab.viewMode === "grid" && fileGrid.dataset.layout === "timeline"));
    const elements = [];
    if (timeline) renderTimelineItems(visibleItems, elements, renderCard);
    else visibleItems.forEach((item) => elements.push(renderCard(item)));
    fileGrid.append(...elements);
    hydrateDriveThumbnails(fileGrid);
  }
  const remaining = isFoldersView && paginate ? 0 : items.length - tab.visibleLimit;
  const itemCount = isFoldersView ? folders.length : items.length;
  pane.heading.hidden = itemCount === 0 || (!!artist && !isArtistCatalog);
  pane.heading.textContent = (isArtistCatalog ? "Imagens nesta pasta" : isFoldersView ? "Pastas" : "Arquivos") + " · " + itemCount;
  updateEmptyState(pane, tab, items.length + (isFoldersView ? 0 : folders.length));
  if (artist && !items.length && !folders.length) {
    pane.emptyTitle.textContent = isArtistCatalog
      ? "Nenhum artista nesta pasta" : "Nenhuma imagem nesta galeria";
    pane.emptySub.textContent = isArtistCatalog
      ? filesHere.length ? "Abra Arquivos para ver o conteúdo desta pasta."
        : "Adicione imagens aqui ou crie uma subpasta para abrir a galeria de um artista."
      : "Adicione imagens ou abra Arquivos para ver outros formatos.";
  }
  pane.more.style.display = !pane.dispose && remaining > 0 ? "inline-flex" : "none";
  if (remaining > 0) pane.more.textContent = "Carregar mais (" + Math.min(PAGE_SIZE, remaining) + ")";
  const stopCoverPreviews = mangaShelf && shelfCoverPreviews.observe(pane.element);
  if (stopCoverPreviews) {
    const disposeCatalog = pane.dispose;
    pane.dispose = (options) => {
      stopCoverPreviews(options);
      disposeCatalog?.();
    };
  }
}

function renderDashboardVisibility() {
  if (dashboard) dashboard.hidden = navState.section !== "home";
}

function getGridClassName(tab) {
  return [
    "grid catalog-grid",
    tab.viewMode === "list" ? "list-view" : "",
    tab.viewMode === "gallery" ? "gallery-view" : "",
    tab.viewMode === "timeline" ? "timeline-view" : "",
    tab.compact ? "compact-view" : "",
    tab.selectMode ? "select-mode" : "",
  ].filter(Boolean).join(" ");
}

function getContentFiles(tab) {
  const strategy = CONTENT_STRATEGIES[tab.contentScope];
  const candidates = strategy ? strategy() : tab.folderId === ROOT_ID
    ? files.filter(isActiveFile) : activeFilesByFolder.get(tab.folderId) || [];
  const content = sortFiles(applyFilter(candidates, tab), tab.sort);
  return tab.contentScope === "recent" ? content.slice(0, 30) : content;
}

function isActiveFile(file) {
  return !file.deletedAt;
}

function updateEmptyState(pane, tab, itemCount) {
  pane.empty.style.display = itemCount === 0 ? "flex" : "none";
  if (itemCount) return;
  const modeMessages = {
    folders: [
      "Sem pastas aqui",
      "Crie uma pasta ou volte para Todos os Arquivos.",
    ],
    timeline: [
      "Linha do tempo vazia",
      "Arquivos com data aparecem organizados aqui.",
    ],
  };
  const scopeMessages = {
    image: ["Nenhuma foto ainda", "Adicione fotos para vê-las aqui."],
    video: ["Nenhum vídeo ainda", "Adicione vídeos para vê-los aqui."],
    document: [
      "Nenhum documento ainda",
      "Adicione documentos para vê-los aqui.",
    ],
    trash: ["Lixeira vazia", "Itens enviados para a lixeira aparecem aqui."],
    favorites: [
      "Sem favoritos",
      "Marque arquivos importantes com estrela para encontra-los rapido.",
    ],
    duplicates: [
      "Sem duplicados",
      "Arquivos iguais pelo hash ou pelo mesmo nome e tamanho aparecem aqui.",
    ],
    recent: ["Nada recente", "Seus envios mais recentes vao aparecer aqui."],
    untagged: [
      "Tudo etiquetado",
      "Arquivos sem etiquetas aparecem aqui para facilitar organizacao.",
    ],
    largeVideos: [
      "Sem vídeos grandes",
      "Vídeos acima de 100 MB aparecem aqui.",
    ],
    important: [
      "Nada importante",
      "Use prioridade importante ou critica para destacar arquivos.",
    ],
  };
  const [title, sub] = modeMessages[tab.viewMode] ||
    scopeMessages[tab.contentScope] || [
      "Cofre vazio",
      "Adicione arquivos para começar a organizar seu acervo.",
    ];
  const filtered =
    !!currentSearch ||
    activeSearchTags.size > 0 ||
    Object.values(advancedFilters).some(Boolean) ||
    activeAccountView !== "all" ||
    minimumRating > 0;
  pane.emptyTitle.textContent = filtered ? "Nenhum resultado encontrado" : title;
  pane.emptySub.textContent = filtered
    ? "Tente outro termo, altere a conta ou limpe os filtros."
    : sub;
  pane.emptyActions.querySelector("[data-library-clear]").hidden = !filtered;
  pane.emptyActions.querySelectorAll("[data-upload], [data-library-create]")
    .forEach((el) => (el.hidden = filtered || tab.contentScope === "trash"));
}

function updateContextualActions() {
  const filterCount = Object.values(advancedFilters).filter(Boolean).length;
  $("filterPanelLabel").textContent = filterCount
    ? `Filtros (${filterCount})`
    : "Filtros";
  if (trashActions) trashActions.hidden = navState.contentScope !== "trash";
  $("viewManga").hidden =
    navState.folderId === ROOT_ID || !getMangaPages(navState.folderId).length;
}

function renderTimelineItems(list, items, renderCard) {
  let lastKey = "";
  list.forEach((file) => {
    const key = monthKey(file);
    if (key !== lastKey) {
      const header = document.createElement("div");
      header.className = "timeline-section";
      header.textContent = monthLabel(file);
      items.push(header);
      lastKey = key;
    }
    items.push(renderCard(file));
  });
}

function monthKey(file) {
  const d = fileDate(file);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(file) {
  const d = fileDate(file);
  return d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

function fileDate(file) {
  const value = file.eventDate || file.createdAt;
  if (typeof value === "string" && value) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const created = dateValue(value);
  return created ? new Date(created) : new Date(0);
}
function countFilesInFolder(folderId) {
  return descendantFileCountByFolder.get(folderId) || 0;
}

function applyFilter(list, tab) {
  const folder = getFolder(tab.folderId);
  const linkedOverride =
    tab.includeLinkedAccounts && folderAccounts(folder || {}).length > 1;
  let result = list.filter((file) =>
    linkedOverride && file.folderId === folder?.id
      ? folderAccounts(folder).includes(recordAccountSlot(file))
      : matchesAccountView(file),
  );
  if (tab.linkedAccountFilter !== "all" && folderAccounts(folder || {}).length > 1)
    result = result.filter((f) => recordAccountSlot(f) === tab.linkedAccountFilter);
  if (minimumRating) result = result.filter((f) => f.rating >= minimumRating);
  if (tab.viewMode === "gallery" || tab.contentScope === "media")
    result = result.filter(
      (f) => f.fileType === "image" || f.fileType === "video",
    );
  if (["image", "video", "document"].includes(tab.contentScope)) {
    result = result.filter((f) => f.fileType === tab.contentScope);
  }
  result = result.filter(matchesAdvancedFilters);
  return result.filter(fileMatchesSearch);
}

function matchesAdvancedFilters(file) {
  if (
    advancedFilters.folderId &&
    (file.folderId || "root") !== advancedFilters.folderId
  )
    return false;
  if (
    advancedFilters.priority &&
    (file.priority || "normal") !== advancedFilters.priority
  )
    return false;
  const d = fileDate(file);
  if (advancedFilters.dateFrom) {
    const from = new Date(advancedFilters.dateFrom + "T00:00:00");
    if (d < from) return false;
  }
  if (advancedFilters.dateTo) {
    const to = new Date(advancedFilters.dateTo + "T23:59:59");
    if (d > to) return false;
  }
  return true;
}

function getDuplicateFiles() {
  return files.filter((file) => duplicateFileIds.has(file.id));
}

function isDuplicateFile(file) {
  return !!file && duplicateFileIds.has(file.id);
}

function sortFiles(list, sort) {
  return [...list].sort((a, b) => {
    if (sort === "rating")
      return (
        (b.rating || 0) - (a.rating || 0) ||
        dateValue(b.createdAt) - dateValue(a.createdAt)
      );
    if (sort === "oldest")
      return dateValue(a.createdAt) - dateValue(b.createdAt);
    if (sort === "name")
      return (a.name || "").localeCompare(b.name || "", "pt-BR");
    if (sort === "size") return (b.size || 0) - (a.size || 0);
    if (sort === "type")
      return (a.fileType || "").localeCompare(b.fileType || "");
    return dateValue(b.createdAt) - dateValue(a.createdAt);
  });
}

function dateValue(value) {
  if (!value) return 0;
  if (value.seconds) return value.seconds * 1000;
  if (value.toDate) return value.toDate().getTime();
  return new Date(value).getTime() || 0;
}

function fileMatchesSearch(file) {
  if (!currentSearch && !activeSearchTags.size) return true;
  const tags = normalizeTagEntries(file.tags);
  const fileTagKeys = new Set(tags.map(tagKey));
  if (
    activeSearchTags.size &&
    [...activeSearchTags].some((key) => !fileTagKeys.has(key))
  )
    return false;
  if (!currentSearch) return true;
  const indexedText = localTextSearch.get(file.id)?.text || "";
  return matchesSearch(
    `${file.name || ""} ${tags.map((tag) => tag.name).join(" ")} ${file.description || ""} ${getFolderPathLabel(file.folderId)} ${indexedText}`,
  );
}

function folderMatchesSearch(folder) {
  const tags = normalizeTagEntries(folder.tags);
  const tagKeys = new Set(tags.map(tagKey));
  if (
    activeSearchTags.size &&
    [...activeSearchTags].some((key) => !tagKeys.has(key))
  )
    return false;
  return matchesSearch(
    `${folder.name || ""} ${tags.map((tag) => tag.name).join(" ")} ${getFolderPathLabel(folder.parentId)}`,
  );
}

function matchesSearch(text) {
  if (!currentSearch) return true;
  return normalizeSearchText(text).includes(currentSearch);
}

function normalizeSearchText(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

function renderTagSearchOptions() {
  if (!searchTagOptions) return;
  const catalog = getTagCatalog();
  const selected = catalog.filter((tag) => activeSearchTags.has(tag.key));
  searchTagsCount.textContent = String(activeSearchTags.size);
  searchTagsCount.hidden = activeSearchTags.size === 0;
  searchTagsLabel.textContent =
    selected.length === 1 ? selected[0].name : "Etiquetas";
  $("clearSearchTags").hidden = activeSearchTags.size === 0;
  searchTagsToggle?.classList.toggle("active", activeSearchTags.size > 0);
  searchTagOptions.innerHTML = catalog.length
    ? catalog
        .map(
          (
            tag,
          ) => `<button class="search-tag-option${activeSearchTags.has(tag.key) ? " active" : ""}" type="button" data-search-tag="${esc(tag.key)}" aria-pressed="${activeSearchTags.has(tag.key)}">
            <span class="tag-color-label" style="${tagInlineStyle(tag)}">${esc(tag.name)}</span>
            <span class="search-tag-usage">${tagUsageText(tag)}</span>
            <span class="search-tag-check" aria-hidden="true">${activeSearchTags.has(tag.key) ? "✓" : ""}</span>
          </button>`,
        )
        .join("")
    : `<p class="tag-empty-message">Crie uma etiqueta em um arquivo ou pasta para ela aparecer aqui.</p>`;
  searchTagOptions.querySelectorAll("[data-search-tag]").forEach((button) => {
    button.onclick = () => toggleSearchTag(button.dataset.searchTag);
  });
}

function toggleSearchTag(key, options = {}) {
  const cleanKey = tagKey(key);
  if (!cleanKey) return;
  if (options.exclusive) activeSearchTags.clear();
  if (!options.exclusive && activeSearchTags.has(cleanKey))
    activeSearchTags.delete(cleanKey);
  else activeSearchTags.add(cleanKey);
  openFilesSection({ render: false, refreshNavigation: false });
  setViewButtonState(navState.viewMode);
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderTagSearchOptions();
  renderGrid();
}

function clearTagSearch() {
  activeSearchTags.clear();
  renderTagSearchOptions();
  renderGrid();
}

function supportsLocalIndex(file) {
  const name = file.name || "";
  const mime = file.mimeType || file.type || "";
  return (
    file.fileType === "image" ||
    mime === "text/plain" ||
    /\.(pdf|txt)$/i.test(name) ||
    mime === "application/pdf"
  );
}

function indexSourceKey(file) {
  return (
    file.contentHash ||
    `${file.driveFileId || file.url || ""}|${file.size || 0}|${file.name || ""}`
  );
}

function albumForPhoto(capturedAt, isScreenshot) {
  if (!capturedAt) return { key: "", label: "" };
  const date = new Date(`${capturedAt}T12:00:00`);
  if (Number.isNaN(date.getTime())) return { key: "", label: "" };
  const month = date.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  const prefix = isScreenshot ? "Capturas de tela" : "Fotos";
  return {
    key: `${isScreenshot ? "screens" : "photos"}-${capturedAt.slice(0, 7)}`,
    label: `${prefix} de ${month}`,
  };
}

async function getPhotoInsights(file, options = {}) {
  if (getFileType(file) !== "image")
    return {
      capturedAt: "",
      dateSource: "",
      isScreenshot: false,
      albumKey: "",
      albumLabel: "",
    };
  if (photoMetadataCache.has(file)) return photoMetadataCache.get(file);
  const metadata = await readPhotoMetadata(file, options);
  const album = albumForPhoto(metadata.capturedAt, metadata.isScreenshot);
  const insights = {
    ...metadata,
    albumKey: album.key,
    albumLabel: album.label,
  };
  photoMetadataCache.set(file, insights);
  return insights;
}

function photoMetadataUpdate(file, insights) {
  const tags = normalizeTagEntries(file.tags);
  if (
    insights.isScreenshot &&
    !tags.some((tag) => tag.key === tagKey("captura-de-tela"))
  )
    tags.push({
      name: "captura-de-tela",
      color: defaultTagColor("captura-de-tela"),
      key: tagKey("captura-de-tela"),
    });
  return {
    eventDate: file.eventDate || insights.capturedAt || "",
    photoDateSource: file.eventDate
      ? file.photoDateSource || "manual"
      : insights.dateSource || "",
    isScreenshot: !!insights.isScreenshot,
    suggestedAlbumKey: insights.albumKey || "",
    suggestedAlbumLabel: insights.albumLabel || "",
    photoMetadataStatus: "processed",
    tags,
  };
}

async function analyzeExistingPhotos() {
  if (!db) {
    showToast("Configure as credenciais primeiro", "error");
    return;
  }
  const pending = files.filter(
    (file) =>
      isActiveFile(file) &&
      file.fileType === "image" &&
      file.photoMetadataStatus !== "processed",
  );
  if (!pending.length) {
    showToast("Todas as imagens atuais ja foram analisadas");
    return;
  }
  const confirmed = await openConfirmDialog({
    title: "Analisar fotos",
    message: `Ler data EXIF e identificar capturas de tela em ${pending.length} imagem(ns)? A leitura ocorre neste navegador.`,
    confirmText: "Analisar",
  });
  if (!confirmed) return;
  const button = $("analyzePhotosBtn");
  button.disabled = true;
  let processed = 0;
  let failed = 0;
  try {
    for (let index = 0; index < pending.length; index += 1) {
      const file = pending[index];
      button.textContent = `Analisando ${index + 1}/${pending.length}`;
      try {
        const blob = await fetchStoredBlob(file);
        const source = new File([blob], file.name || "foto", {
          type: file.mimeType || blob.type || "image/jpeg",
        });
        const insights = await getPhotoInsights(source, {
          allowFileDateFallback: false,
        });
        await updateDoc(
          doc(db, "vault_files", file.id),
          photoMetadataUpdate(file, insights),
        );
        processed += 1;
      } catch (error) {
        console.warn("Nao foi possivel analisar a foto", file.name, error);
        failed += 1;
      }
    }
  } finally {
    button.disabled = false;
    button.textContent = "Analisar fotos";
  }
  addHistory(`Fotos analisadas: ${processed}`);
  showToast(
    failed
      ? `${processed} foto(s) analisada(s), ${failed} com erro`
      : `${processed} foto(s) analisada(s)`,
    failed ? "error" : "success",
  );
}

async function resolveIndexSource(file, sourceFile = null) {
  if (sourceFile) return sourceFile;
  const blob = await fetchStoredBlob(file);
  return new File([blob], file.name || "arquivo", {
    type: file.mimeType || blob.type,
  });
}

async function indexFileLocally(file, sourceFile = null, onProgress = null) {
  if (!supportsLocalIndex(file)) return { status: "unsupported" };
  const sourceKey = indexSourceKey(file);
  const existing = localTextSearch.get(file.id);
  if (existing?.sourceKey === sourceKey) return { status: "already" };
  const source = await resolveIndexSource(file, sourceFile);
  const extracted = await extractSearchText(source, onProgress);
  // A queued OCR/extraction may finish after the user protected this file.
  if (!fileById.has(file.id)) return { status: "unavailable" };
  await localTextSearch.put({
    id: file.id,
    text: extracted.text || "",
    method: extracted.method,
    sourceKey,
    truncated: !!extracted.truncated,
    indexedAt: new Date().toISOString(),
  });
  return { status: "indexed", ...extracted };
}

function scheduleLocalIndex(file, sourceFile = null) {
  searchIndexQueue = searchIndexQueue
    .then(() => indexFileLocally(file, sourceFile))
    .then((result) => {
      if (result.status === "indexed") renderGrid();
      return result;
    })
    .catch((error) => {
      console.warn("Nao foi possivel indexar arquivo", error);
      return { status: "failed", error };
    });
  return searchIndexQueue;
}

async function indexSearchLibrary() {
  const candidates = files.filter(
    (file) => isActiveFile(file) && supportsLocalIndex(file),
  );
  const pending = candidates.filter(
    (file) => localTextSearch.get(file.id)?.sourceKey !== indexSourceKey(file),
  );
  if (!pending.length) {
    showToast(
      candidates.length
        ? "Todos os arquivos compativeis ja foram indexados"
        : "Nenhum arquivo compativel para indexar",
    );
    return;
  }
  const confirmed = await openConfirmDialog({
    title: "Indexar busca local",
    message: `Extrair texto de ${pending.length} arquivo(s) neste navegador? PDFs escaneados usam OCR e podem levar alguns minutos.`,
    confirmText: "Indexar",
  });
  if (!confirmed) return;

  const button = $("indexSearchBtn");
  button.disabled = true;
  let indexed = 0;
  let failed = 0;
  try {
    for (let index = 0; index < pending.length; index += 1) {
      const file = pending[index];
      button.textContent = `Indexando ${index + 1}/${pending.length}`;
      showToast(`Indexando ${index + 1}/${pending.length}: ${file.name}`);
      try {
        const result = await scheduleLocalIndex(file, null);
        if (result.status === "indexed") indexed += 1;
        if (result.status === "failed") failed += 1;
      } catch {
        failed += 1;
      }
    }
  } finally {
    button.disabled = false;
    button.textContent = "Indexar busca local";
  }
  renderGrid();
  showToast(
    failed
      ? `${indexed} indexado(s), ${failed} com erro`
      : `${indexed} arquivo(s) indexado(s)`,
    failed ? "error" : "success",
  );
}

async function clearLocalSearchIndex() {
  const count = localTextSearch.count();
  if (!count) {
    showToast("O indice local ja esta vazio");
    return;
  }
  const confirmed = await openConfirmDialog({
    title: "Limpar indice local",
    message: `Remover o texto extraido de ${count} arquivo(s) somente deste navegador? Os arquivos originais nao serao afetados.`,
    confirmText: "Limpar",
    danger: true,
  });
  if (!confirmed) return;
  await localTextSearch.clear();
  renderGrid();
  showToast("Indice local removido", "success");
}

// ??? File Card ????????????????????????????????????????????
let artworkLightboxOpener = null;

function makeFileCard(file, tab = libraryTabs.active, artwork = false) {
  const card = document.createElement("div");
  const typeLabel =
    { image: "IMG", video: "VID", document: "DOC" }[file.fileType] || "FILE";
  const mediaLayout = getMediaLayout(file);
  const isMedia = file.fileType === "image" || file.fileType === "video";
  const description = artwork ? "" : String(file.description || "").trim();
  card.className =
    "file-card" +
    (file.favorite ? " is-favorite" : "") +
    (file.priority === "important" || file.priority === "critical"
      ? " is-priority"
      : "") +
    (isDuplicateFile(file) ? " is-duplicate" : "") +
    (tab.selectedIds.has(file.id) ? " selected" : "") +
    (isMedia ? ` media-${mediaLayout.orientation}` : "");

  if (artwork) {
    card.dataset.artworkId = file.id;
    card.style.setProperty("--artwork-ratio", String(artworkRatio(file) || learnedArtworkRatios.get(file.id) || 1));
  }

  let thumbHtml = "";
  if (file.fileType === "image") {
    const thumb = mediaThumbUrl(file, 520, 360);
    thumbHtml = thumb
      ? `<img src="${esc(thumb)}" data-drive-file-id="${isGoogleDriveRecord(file) ? esc(file.id) : ""}" alt="${esc(file.name)}" loading="lazy" />`
      : `<span class="thumb-icon drive-thumb-placeholder" data-drive-thumb-id="${esc(file.id)}">${icon("Image")}</span>`;
  } else if (file.fileType === "video") {
    const poster = mediaThumbUrl(file, 520, 360);
    thumbHtml = `${poster ? `<img src="${poster}" data-drive-file-id="${isGoogleDriveRecord(file) ? esc(file.id) : ""}" alt="${esc(file.name)}" loading="lazy" />` : `<span class="thumb-icon drive-thumb-placeholder" data-drive-thumb-id="${esc(file.id)}">${icon("Film")}</span>`}
      <div class="play-overlay">
        <div class="play-indicator">${icon("Play")}</div>
      </div>`;
  } else {
    thumbHtml = `<span class="thumb-icon">${docIcon(file.name)}</span>`;
  }
  const unavailableAccount =
    isGoogleDriveRecord(file) &&
    !driveManager?.isConnected(recordAccountSlot(file));
  if (unavailableAccount)
    thumbHtml =
      '<span class="account-unavailable">Indisponível: reconectar conta</span>';

  const favClass = file.favorite ? "fav-btn active" : "fav-btn";
  const favTitle = file.favorite ? "Remover dos favoritos" : "Favoritar";
  const tags = artwork ? [] : normalizeTagEntries(file.tags);
  const isTrash = tab.contentScope === "trash" || file.deletedAt;
  const priorityLabel =
    { important: "Importante", critical: "Muito importante" }[file.priority] ||
    "";
  const folderLabel = artwork ? "" : getFolderPathLabel(file.folderId);
  const automaticLabels = [
    file.isScreenshot ? "Captura de tela" : "",
    file.suggestedAlbumLabel || "",
  ].filter(Boolean);
  const thumbBlock = `
    <div class="file-thumb">
      ${thumbHtml}
      ${artwork ? "" : `<span class="file-type-badge">${typeLabel}</span>
      <span class="account-badge file-account-badge" style="--account-color:${/^#[\da-f]{6}$/i.test(accountIdentities[recordAccountSlot(file)]?.color) ? accountIdentities[recordAccountSlot(file)].color : "var(--accent)"}">${esc(accountBadge(file))}</span>`}
      <button class="${favClass}" title="${favTitle}" aria-label="${favTitle}" aria-pressed="${!!file.favorite}">${icon("Star")}</button>
      ${!artwork && isMedia && !isTrash ? `<button type="button" class="hall-pin-btn" aria-label="Fixar ou editar destaque" aria-pressed="${!!pinFor(file, activeAccountView)}" title="Fixar ou editar destaque">${icon("Pin")}</button>` : ""}
      <button type="button" class="select-checkbox" aria-label="Selecionar ${esc(file.name)}" aria-pressed="${tab.selectedIds.has(file.id)}"><span class="chk">${icon(tab.selectedIds.has(file.id) ? "Check" : "Square")}</span></button>
    </div>`;

  card.innerHTML = `
    ${isMedia ? `<div class="file-media-frame">${thumbBlock}</div>` : thumbBlock}
    <div class="file-info">
      <div class="file-card-heading">
        <button type="button" class="file-name" title="${esc(file.name)}">${esc(file.name)}</button>
        <div class="file-actions">
          ${isTrash ? '<button class="file-action-btn restore-btn" title="Restaurar">Restaurar</button>'
            : artwork ? "" : `<button class="file-action-btn download-btn" title="Baixar arquivo" aria-label="Baixar ${esc(file.name)}" type="button">${icon("Download")}</button>`}
          <button class="file-action-btn action-menu-btn" title="Mais opções" aria-label="Mais opções" aria-haspopup="menu" aria-expanded="false" type="button">${icon("MoreHorizontal")}</button>
          <div class="file-action-menu" role="menu" aria-label="Opções de ${esc(file.name)}"></div>
        </div>
      </div>
      ${artwork ? "" : `<div class="file-card-details">
        ${file.rating ? `<span class="file-rating" aria-label="${file.rating} estrelas">${"★".repeat(file.rating)}</span>` : ""}
        ${dateSummary(file) ? `<span class="date-summary">${esc(dateSummary(file))}</span>` : ""}
        <span class="file-size">${isTrash ? "Lixeira" : fmtSize(file.size)}</span>
      </div>
      <div class="file-meta">
        ${priorityLabel ? `<span class="priority-badge">${priorityLabel}</span>` : ""}
        ${folderLabel ? `<span class="file-folder-path">${esc(folderLabel)}</span>` : ""}
        ${automaticLabels.map((label) => `<span class="auto-badge">${esc(label)}</span>`).join("")}
        ${isMedia && description ? `<button type="button" class="media-description file-description" title="Editar descricao">${esc(description)}</button>` : ""}
        ${!isMedia && description ? `<p class="file-description">${esc(description)}</p>` : ""}
        ${customFieldSummary(file) ? `<p class="file-description">${esc(customFieldSummary(file))}</p>` : ""}
        ${tags.length ? `<div class="tag-row">${renderTagPills(tags, { interactive: true })}</div>` : ""}
      </div>`}
    </div>`;

  if (artwork) card.querySelector(".file-name").setAttribute("aria-label", file.name);
  const actionMenuBtn = card.querySelector(".action-menu-btn");
  const actionMenu = card.querySelector(".file-action-menu");
  actionMenuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const shouldOpen = !actionMenu?.classList.contains("active");
    closeActionMenus();
    if (shouldOpen && actionMenu) {
      if (!actionMenu.childElementCount) populateMenu();
      actionMenu.classList.add("active");
      card.classList.add("menu-open");
      actionMenuBtn.setAttribute("aria-expanded", "true");
      actionMenu.scrollTop = 0;
      positionActionMenu(actionMenu);
      actionMenu.querySelector('[role="menuitem"]')?.focus({ preventScroll: true });
    }
  });
  actionMenu?.addEventListener("keydown", event => handleMenuKeys(event, actionMenu, closeActionMenus));
  actionMenuBtn?.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (actionMenu.classList.contains("active")) actionMenu.querySelector('[role="menuitem"]')?.focus();
      else actionMenuBtn.click();
    }
  });
  card
    .querySelector(".file-actions")
    .addEventListener("click", (e) => e.stopPropagation());

  const bindAction = (selector, handler) => {
    card.querySelector(selector)?.addEventListener("click", (e) => {
      e.stopPropagation();
      closeActionMenus(!!e.target.closest(".file-action-menu"));
      handler();
    });
  };
  bindAction(".hall-pin-btn", () =>
    hallUI.editPin(file).catch((error) => showToast(error.message, "error")),
  );
  const download = () => unavailableAccount ? openAccountsModal() : downloadStoredFile(file);
  bindAction(".download-btn", download);
  bindAction(".restore-btn", () => restoreFile(file));
  function populateMenu() {
    const item = (kind, label, symbol, handler, danger = false) =>
      ({ kind, label, symbol, handler, danger });
    const media = file.fileType === "image";
    const drive = isGoogleDriveRecord(file);
    const removeMissing = async () => {
      const confirmed = await openConfirmDialog({
        title: "Remover registro ausente?",
        message: "Somente o registro do catálogo será removido. Nenhum arquivo será apagado do Drive.",
        confirmText: "Remover registro",
      });
      if (!confirmed) return;
      try {
        await deleteDoc(doc(db, "vault_files", file.id));
        await localTextSearch.remove(file.id);
        await removeThumbnails([file.id]);
      } catch (error) {
        showToast(error.message, "error");
      }
    };
    const groups = isTrash ? [[
      item("permanent-delete", "Excluir definitivo", "Trash2", () => permanentlyDeleteFile(file), true),
    ]] : [
      [
        !tab.selectMode && item("file-open", "Abrir", "ArrowRight", () => card.click()),
        media && item("manga-btn-card", "Ler pasta", "BookOpen", () => openMangaReader(file)),
        item("menu-download", "Baixar", "Download", download),
        item("info-btn", "Info completa", "FileText", () => editFileInfo(file)),
      ], [
        item("rename-btn", "Renomear", "FileText", () => renameFile(file)),
        item("description-btn", "Descrição", "List", () => openDescriptionModal(file)),
        item("tags-btn", "Etiquetas", "Tags", () => editTags(file)),
        !!file.folderId && isMedia && item("cover-btn", "Usar como capa", "Image", () => setFolderCover(file)),
      ], [
        item("move-btn", "Mover para pasta", "Folder", () => openMoveModal(file)),
        item("share-btn", "Copiar link", "Copy", () => shareFile(file)),
        drive && item("copy-account-btn", "Copiar para outra conta", "Copy", () => copyFileToAnotherAccount(file)),
        drive && item("move-account-btn", "Mover para outra conta", "Cloud", () => copyFileToAnotherAccount(file, true)),
        item("private-vault-btn", "Guardar no cofre", "ShieldAlert", () => privateVaultUI.protect("vault_files", file.id)),
      ], [
        item("file-delete", "Enviar para lixeira", "Trash2", () => deleteFile(file), true),
        file.missing && item("remove-missing-record", "Remover registro ausente", "Trash2", removeMissing, true),
      ],
    ];
    const entries = groups.map(group => group.filter(Boolean));
    const caption = `<div class="file-menu-caption" aria-hidden="true">${esc(file.name)}</div>`;
    actionMenu.innerHTML = caption + entries.map(group => group.map(({ kind, label, symbol, danger }) =>
      `<button class="file-menu-item ${kind}${danger ? " danger" : ""}" type="button" role="menuitem" tabindex="-1">${icon(symbol)}${label}</button>`,
    ).join("")).join('<hr role="separator">');
    for (const { kind, handler } of entries.flat()) bindAction("." + kind, handler);
  }
  card.querySelectorAll(".media-description").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      closeActionMenus();
      openDescriptionModal(file);
    });
  });
  card.querySelectorAll("[data-card-tag]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleSearchTag(el.dataset.cardTag, { exclusive: true });
      searchTagsPanel.hidden = true;
      searchTagsToggle.setAttribute("aria-expanded", "false");
    });
  });

  // Favorito
  card.querySelector(".fav-btn").onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(file);
  };

  // Checkbox de selecao
  card.querySelector(".select-checkbox").onclick = (e) => {
    e.stopPropagation();
    toggleSelect(file.id);
  };

  card.onclick = () => {
    if (tab.selectMode) {
      toggleSelect(file.id);
      return;
    }
    if (file.deletedAt) return;
    if (unavailableAccount) {
      openAccountsModal();
      return;
    }
    openLightbox(file, artwork ? { id: file.id, tabId: tab.id } : null);
  };
  card.addEventListener("contextmenu", (event) => {
    if (event.target.closest(".file-action-menu")) return;
    event.preventDefault();
    if (actionMenuBtn.getAttribute("aria-expanded") !== "true") actionMenuBtn.click();
  });
  card.draggable = !isTrash;
  card.addEventListener("dragstart", (e) => {
    const ids = tab.selectedIds.has(file.id) ? [...tab.selectedIds] : [file.id];
    libraryPaneView?.startDrag(card);
    e.dataTransfer.setData(FILE_DRAG_TYPE, JSON.stringify(ids));
    e.dataTransfer.setData("text/plain", file.id);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("is-dragging");
    document.body.classList.add("dragging-library-files");
    document.body.dataset.dragCount = String(ids.length);
  });

  const mediaEl = card.querySelector(".file-thumb img, .file-thumb video");
  if (file.missing) markFileUnavailable(card, file);
  if (mediaEl) {
    let retriedDriveThumbnail = false;
    mediaEl.addEventListener("error", async () => {
      if (
        isGoogleDriveRecord(file) &&
        mediaEl.tagName === "IMG" &&
        !retriedDriveThumbnail
      ) {
        retriedDriveThumbnail = true;
        driveThumbnailCache.delete(file.id);
        driveThumbnailSavedAt.delete(file.id);
        const refreshed = await loadDriveThumbnail(file, true);
        if (refreshed) {
          mediaEl.src = refreshed;
          return;
        }
      }
      markFileUnavailable(card, file);
    });
  }
  if (
    mediaEl &&
    !file.width &&
    !file.height &&
    !file.mediaWidth &&
    !file.mediaHeight
  ) {
    mediaEl.addEventListener(
      "load",
      () => {
        applyLoadedMediaOrientation(card, mediaEl);
        if (artwork && mediaEl.naturalHeight)
          card.style.setProperty("--artwork-ratio", String(mediaEl.naturalWidth / mediaEl.naturalHeight));
      },
      { once: true },
    );
    mediaEl.addEventListener(
      "loadedmetadata",
      () => applyLoadedMediaOrientation(card, mediaEl),
      { once: true },
    );
    if (mediaEl.complete || mediaEl.readyState >= 1)
      applyLoadedMediaOrientation(card, mediaEl);
  }
  return card;
}

function positionActionMenu(menu) {
  const bounds = (menu.closest(".is-split .library-pane") || $("content")).getBoundingClientRect();
  const anchor = menu.parentElement.getBoundingClientRect();
  // Leave room for the gap beside the button and the edge of the scroll area.
  const margin = 8;
  menu.style.setProperty("--menu-available-width", `${Math.max(0, bounds.width - margin * 2)}px`);
  const clearance = 7 + margin;
  const above = anchor.top - Math.max(0, bounds.top) - clearance;
  const below =
    Math.min(window.innerHeight, bounds.bottom) - anchor.bottom - clearance;
  const openAbove = above > below && below < menu.scrollHeight + 2;
  menu.classList.toggle("opens-above", openAbove);
  menu.style.setProperty("--menu-space", `${Math.max(0, openAbove ? above : below)}px`);
  const left = Math.max(0, bounds.left) + margin;
  menu.style.right = `${Math.min(0, anchor.right - menu.offsetWidth - left)}px`;
}

window.addEventListener("resize", () => {
  const menu = document.querySelector(".file-action-menu.active");
  if (menu) positionActionMenu(menu);
});

function closeActionMenus(restoreFocus = false) {
  document.querySelectorAll(".file-action-menu.active").forEach((menu) => {
    menu.classList.remove("active");
    const card = menu.closest(".file-card");
    card?.classList.remove("menu-open");
    const trigger = card?.querySelector(".action-menu-btn");
    trigger?.setAttribute("aria-expanded", "false");
    if (restoreFocus) trigger?.focus({ preventScroll: true });
    menu.replaceChildren();
  });
}

function markFileUnavailable(card, file = null) {
  const thumb = card.querySelector(".file-thumb");
  if (!thumb) return;
  card.classList.add("file-unavailable");
  thumb.querySelectorAll("img, video").forEach((el) => el.remove());
  if (thumb.querySelector(".missing-media")) return;
  thumb.insertAdjacentHTML(
    "afterbegin",
    `
    <div class="missing-media">
      <span class="missing-media-title">${file?.emptyInDrive ? "Imagem vazia" : "Conflito de armazenamento"}</span>
      <span class="missing-media-sub">${file?.emptyInDrive ? "0 B no Google Drive. Reenvie o original." : file?.conflictReason === "trashed_in_drive" ? "O arquivo está na lixeira do Google Drive" : file?.conflictReason === "removed_from_drive" ? "O arquivo foi removido diretamente do Google Drive" : "Não foi encontrado no armazenamento"}</span>
    </div>
  `,
  );
}

function getMediaLayout(file) {
  const w = Number(file.width || file.mediaWidth);
  const h = Number(file.height || file.mediaHeight);
  if (!w || !h) return { orientation: "horizontal" };
  return mediaLayoutFromSize(w, h);
}

function mediaLayoutFromSize(w, h) {
  const ratioValue = w / h;
  const orientation = ratioValue < 1 ? "vertical" : "horizontal";
  return { orientation };
}

function applyLoadedMediaOrientation(card, mediaEl) {
  const w = mediaEl.naturalWidth || mediaEl.videoWidth;
  const h = mediaEl.naturalHeight || mediaEl.videoHeight;
  if (!w || !h) return;
  const layout = mediaLayoutFromSize(w, h);
  setMediaOrientationClass(card, layout.orientation);
}

function setMediaOrientationClass(card, orientation) {
  card.classList.remove("media-horizontal", "media-vertical");
  card.classList.add(
    orientation === "vertical" ? "media-vertical" : "media-horizontal",
  );
}

function cloudThumb(publicId, resourceType, w, h, coverTime = null) {
  if (!publicId || !cloudName) return "";
  const type = resourceType === "video" ? "video" : "image";
  const fmt = resourceType === "video" ? "f_jpg" : "f_auto";
  const dims = qualityDims(w, h);
  const cover =
    resourceType === "video" && Number.isFinite(Number(coverTime))
      ? `so_${Math.max(0, Math.round(Number(coverTime)))},`
      : "";
  return `https://res.cloudinary.com/${cloudName}/${type}/upload/${cover}c_fit,w_${dims.w},h_${dims.h},q_auto,${fmt}/${publicId}`;
}

function cloudPreview(publicId, resourceType, w = 1920, h = 1440) {
  if (!publicId || !cloudName) return "";
  const type = resourceType === "video" ? "video" : "image";
  return `https://res.cloudinary.com/${cloudName}/${type}/upload/c_limit,w_${w},h_${h},q_auto,f_auto/${publicId}`;
}

function mediaThumbUrl(file, w = 520, h = 360) {
  if (!file) return "";
  if (file.customCover) return file.customCover;
  const coverCandidate = file.coverFileId && fileById.get(file.coverFileId);
  const cover =
    coverCandidate && matchesAccountView(coverCandidate)
      ? coverCandidate
      : null;
  if (cover && !cover.deletedAt && cover.fileType === "image")
    return mediaThumbUrl(cover, w, h);
  if (isGoogleDriveRecord(file))
    return driveThumbnailCache.get(file.id) || file.driveThumbnailLink || "";
  if (file.fileType === "image")
    return cloudThumb(file.cloudPublicId, "image", w, h) || file.url || "";
  if (file.fileType === "video")
    return cloudThumb(file.cloudPublicId, "video", w, h, file.coverTime) || "";
  return "";
}

function persistDriveThumbnailCache() {
  try {
    const entries = [...driveThumbnailCache.entries()]
      .map(([id, url]) => ({
        id,
        url,
        savedAt: driveThumbnailSavedAt.get(id) || Date.now(),
      }))
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(0, DRIVE_THUMBNAIL_CACHE_LIMIT);
    localStorage.setItem(DRIVE_THUMBNAIL_CACHE_KEY, JSON.stringify(entries));
  } catch {
    // A biblioteca continua usando o cache em memória quando a cota local acaba.
  }
}

function rememberDriveThumbnail(id, url) {
  if (!id || !url) return;
  driveThumbnailCache.set(id, url);
  driveThumbnailSavedAt.set(id, Date.now());
  void saveThumbnail(id, url).catch(() => {});
  persistDriveThumbnailCache();
}

async function loadDriveThumbnail(file, force = false) {
  if (file.customCover) return file.customCover;
  const coverCandidate = file.coverFileId && fileById.get(file.coverFileId);
  const cover =
    coverCandidate && matchesAccountView(coverCandidate)
      ? coverCandidate
      : null;
  if (cover && !cover.deletedAt && cover.fileType === "image")
    return isGoogleDriveRecord(cover)
      ? loadDriveThumbnail(cover, force)
      : mediaThumbUrl(cover);
  if (
    !isGoogleDriveRecord(file) ||
    !driveManager?.isConnected(recordAccountSlot(file))
  )
    return "";
  if (!force && driveThumbnailCache.has(file.id) && Number(file.size || 0) > 0)
    return driveThumbnailCache.get(file.id);
  if (!force && driveThumbnailRequests.has(file.id))
    return driveThumbnailRequests.get(file.id);
  const request = driveManager
    .getMetadata(recordAccountSlot(file), file.driveFileId)
    .then((metadata) => {
      if (!fileById.has(file.id)) return "";
      if (metadata.size !== undefined) {
        const actualSize = Number(metadata.size);
        if (Number.isFinite(actualSize)) {
          file.emptyInDrive = file.fileType === "image" && actualSize === 0;
          if (actualSize !== Number(file.size || 0)) {
            file.size = actualSize;
            updateDoc(doc(db, "vault_files", file.id), {
              size: actualSize,
            }).catch((error) => console.warn("Tamanho não atualizado", error));
          }
        }
      }
      const thumbnail = metadata.thumbnailLink || "";
      if (thumbnail) rememberDriveThumbnail(file.id, thumbnail);
      file.driveThumbnailLink = thumbnail;
      file.driveWebViewLink =
        metadata.webViewLink || file.driveWebViewLink || "";
      file.driveWebContentLink =
        metadata.webContentLink || file.driveWebContentLink || "";
      return thumbnail;
    })
    .catch((error) => {
      console.warn(`Miniatura indisponivel para ${file.name}`, error);
      return "";
    })
    .finally(() => driveThumbnailRequests.delete(file.id));
  driveThumbnailRequests.set(file.id, request);
  return request;
}

function hydrateDriveThumbnails(root = document) {
  const ids = new Set();
  root
    .querySelectorAll?.("[data-drive-file-id], [data-drive-thumb-id]")
    .forEach((element) => {
      const id = element.dataset.driveFileId || element.dataset.driveThumbId;
      if (id) ids.add(id);
    });
  ids.forEach(async (id) => {
    const file = fileById.get(id);
    if (!file) return;
    let thumbnail = await loadDriveThumbnail(file);
    const current = fileById.get(id);
    if (!current || current.deletedAt) return;
    if (current.emptyInDrive) {
      root
        .querySelectorAll?.(
          `[data-drive-file-id="${CSS.escape(id)}"], [data-drive-thumb-id="${CSS.escape(id)}"]`,
        )
        .forEach((element) => {
          const card = element.closest(".file-card");
          if (card) markFileUnavailable(card, current);
        });
      return;
    }
    if (current.customCover || current.coverFileId)
      thumbnail = (await loadDriveThumbnail(current)) || mediaThumbUrl(current);
    if (!thumbnail) return;
    root
      .querySelectorAll?.(`[data-drive-file-id="${CSS.escape(id)}"]`)
      .forEach((image) => {
        if (image.src !== thumbnail) image.src = thumbnail;
      });
    root
      .querySelectorAll?.(`[data-drive-thumb-id="${CSS.escape(id)}"]`)
      .forEach((placeholder) => {
        const image = document.createElement("img");
        image.src = thumbnail;
        image.alt = file.name || "Arquivo";
        image.loading = "lazy";
        image.dataset.driveFileId = id;
        placeholder.closest(".folder-card-cover")?.classList.add("has-cover");
        placeholder.replaceWith(image);
      });
  });
}

document.addEventListener(
  "error",
  (event) => {
    const image = event.target;
    const id = image?.dataset?.driveFileId;
    if (!id || image.dataset.driveRefreshAttempted) return;
    image.dataset.driveRefreshAttempted = "true";
    const file = fileById.get(id);
    if (!file) return;
    loadDriveThumbnail(file, true).then((thumbnail) => {
      if (thumbnail && image.dataset.driveFileId === id) image.src = thumbnail;
    });
  },
  true,
);

async function fetchStoredBlob(file, signal) {
  if (isGoogleDriveRecord(file)) {
    const blob = await driveManager.getBlob(
      recordAccountSlot(file),
      file.driveFileId,
      true,
      { signal },
    );
    if (file.fileType === "image" && blob.size === 0)
      throw new Error(
        "A imagem no Google Drive está vazia (0 B). Reenvie o arquivo original.",
      );
    return blob;
  }
  if (!file.url) throw new Error("Arquivo sem endereco de origem");
  const response = await fetch(file.url, { signal });
  if (!response.ok)
    throw new Error(`Nao foi possivel carregar o arquivo (${response.status})`);
  return response.blob();
}

async function storedObjectUrl(file) {
  if (!isGoogleDriveRecord(file)) return file.url || "";
  if (driveObjectUrls.has(file.id)) return driveObjectUrls.get(file.id);
  const url = URL.createObjectURL(await fetchStoredBlob(file));
  driveObjectUrls.set(file.id, url);
  return url;
}

async function downloadStoredFile(file, { bulk = false } = {}) {
  try {
    showToast(`Preparando ${file.name}...`);
    const url = URL.createObjectURL(await fetchStoredBlob(file));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file.name || "arquivo";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch (error) {
    if (
      !bulk &&
      !isGoogleDriveRecord(file) &&
      error instanceof TypeError &&
      /^https?:\/\//i.test(file.url)
    ) {
      const open = await openConfirmDialog({
        title: "Download direto indisponível",
        message: "O navegador não conseguiu baixar o arquivo. Abrir o link original em outra aba para salvar manualmente?",
        confirmText: "Abrir original",
      });
      if (open) window.open(file.url, "_blank", "noopener,noreferrer");
    } else showToast(error.message, "error");
    return false;
  }
}

function qualityDims(w, h) {
  const scale = { low: 0.55, medium: 1, high: 1.55 }[thumbQuality] || 1;
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

function docIcon(name) {
  const ext = (name || "").split(".").pop().toLowerCase();
  return (
    {
      pdf: "PDF",
      psd: "PSD",
      doc: "DOC",
      docx: "DOC",
      txt: "TXT",
      zip: "ZIP",
      rar: "RAR",
      xls: "XLS",
      xlsx: "XLS",
    }[ext] || "FILE"
  );
}

// ??? Folder Card ??????????????????????????????????????????
function resolveFolderCover(folder, mangaShelf) {
  const coverCandidate = folder.coverFileId
    ? fileById.get(folder.coverFileId)
    : null;
  const coverFile =
    coverCandidate &&
    !coverCandidate.deletedAt &&
    matchesAccountView(coverCandidate) &&
    ["image", "video"].includes(coverCandidate.fileType)
      ? coverCandidate
      : getAutomaticFolderCover(folder.id);
  const customCover =
    recordAccountSlot(folder) === activeAccountView || activeAccountView === "all"
      ? folder.customCover
      : "";
  const coverUrl = customCover || folderCoverUrl(coverFile, mangaShelf);
  const driveCover = !customCover && isGoogleDriveRecord(coverFile) ? coverFile : null;
  return { coverFile, coverUrl, driveCover };
}

function makeFolderCard(folder, count, mangaShelf) {
  const card = document.createElement("div");
  card.className = "folder-card";
  const { coverFile, coverUrl, driveCover } = resolveFolderCover(folder, mangaShelf);
  const upgradeCover = mangaShelf && driveCover?.fileType === "image" &&
    !driveCover.customCover && !driveCover.coverFileId;
  const coverRatio =
    coverFile?.width && coverFile?.height
      ? `${coverFile.width} / ${coverFile.height}`
      : coverFile?.fileType === "image" || folder.customCover
        ? "3 / 4"
        : "16 / 9";
  const subCount = descendantFolderCountByFolder.get(folder.id) || 0;
  card.style.setProperty("--folder-cover-ratio", coverRatio);
  card.innerHTML = `
    <div class="folder-card-cover ${coverUrl ? "has-cover" : ""}"${upgradeCover ? ` data-shelf-cover-id="${esc(driveCover.id)}"` : ""}>
      ${coverUrl ? `<img src="${esc(coverUrl)}" data-drive-file-id="${driveCover ? esc(driveCover.id) : ""}" alt="${esc(folder.name)}" loading="lazy" />` : `<span${driveCover ? ` data-drive-thumb-id="${esc(driveCover.id)}"` : ""}>${icon("Folder")}</span>`}
      <span class="account-badge folder-card-account">${accountBadge(folder)}</span>
      <button class="folder-card-cover-btn" type="button" title="Escolher capa da pasta">Capa</button>
    </div>
    <div class="folder-card-inner">
      <div class="folder-card-main">
        <button type="button" class="folder-card-name" title="${esc(folder.name)}">${esc(folder.name)}</button>
        ${count === null ? "" : `<span class="folder-card-count">${count} arquivo${count === 1 ? "" : "s"}${subCount ? ` · ${subCount} subpasta${subCount === 1 ? "" : "s"}` : ""}</span>`}
        ${normalizeTagEntries(folder.tags).length ? `<div class="folder-card-tags tag-row">${renderTagPills(folder.tags, { interactive: true })}</div>` : ""}
      </div>
      <button class="folder-card-menu-btn" type="button" title="Mais opcoes" aria-label="Mais opcoes" aria-expanded="false">${icon("MoreHorizontal")}</button>
    </div>`;
  card.querySelector(".folder-card-cover-btn").onclick = (e) => {
    e.stopPropagation();
    openFolderCoverPicker(folder);
  };
  card.querySelector(".folder-card-menu-btn").onclick = (e) => {
    e.stopPropagation();
    openFolderActionsModal(folder);
  };
  card.querySelectorAll("[data-card-tag]").forEach((button) => {
    button.onclick = (event) => {
      event.stopPropagation();
      toggleSearchTag(button.dataset.cardTag, { exclusive: true });
    };
  });
  card.onclick = () => navigateFolder(folder.id);
  attachFolderInteractions(card, folder.id);
  return card;
}

function openFolderActionsModal(folder) {
  folderForActions = folder;
  folderActionsTitle.textContent = folder.name || "Pasta";
  folderActionPin.textContent = pinnedFolderIds.has(folder.id)
    ? "Desafixar da barra lateral"
    : "Fixar na barra lateral";
  folderActionsModal.classList.add("active");
}

function closeFolderActionsModal() {
  folderActionsModal.classList.remove("active");
  folderForActions = null;
}

function getFolderPathLabel(folderId) {
  return getFolderPath(folderId)
    .map((seg) => seg.name)
    .join(" / ");
}

function folderCoverUrl(file, portrait = false) {
  return portrait ? mediaThumbUrl(file, 840, 1176) : mediaThumbUrl(file, 520, 260);
}

function getAutomaticFolderCover(folderId) {
  automaticFolderCovers ||= buildFolderCoverIndex(
    folders,
    files.filter(matchesAccountView),
  );
  return automaticFolderCovers.get(folderId) || null;
}

async function setFolderCover(file) {
  if (!file.folderId) {
    showToast("Mova o arquivo para uma pasta primeiro", "error");
    return;
  }
  try {
    await updateDoc(doc(db, "vault_folders", file.folderId), {
      coverFileId: file.id,
      customCover: null,
    });
    addHistory(`Capa da pasta: ${file.name}`);
    showToast("Capa da pasta atualizada", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

function openFolderCoverPicker(folder) {
  videoToCover = null;
  folderToCover = folder;
  renderCoverPicker(folder, getImagesForFolderTree(folder.id));
}

function openVideoCoverPicker(file) {
  folderToCover = null;
  videoToCover = file;
  renderCoverPicker(
    file,
    files
      .filter((item) => !item.deletedAt && item.fileType === "image")
      .sort(comparePageFiles),
  );
}

function renderCoverPicker(target, imageFiles) {
  const folder = target;
  coverModalTitle.textContent = `Capa de ${folder.name || "pasta"}`;
  coverModalSub.textContent = imageFiles.length
    ? "Escolha uma imagem desta pasta ou de qualquer subpasta."
    : "Nenhuma imagem encontrada nesta pasta ou nas subpastas.";
  clearFolderCoverBtn.hidden =
    !folder.coverFileId && !folder.customCover && folder.coverTime == null;
  $("coverUpload").value = "";
  coverPickerGrid.innerHTML = imageFiles.length
    ? imageFiles
        .map((file) => {
          const thumb = folderCoverUrl(file) || file.url || "";
          const active = folder.coverFileId === file.id ? " active" : "";
          const path = getFolderPathLabel(file.folderId) || "Raiz";
          return `
        <button class="cover-option${active}" type="button" data-file-id="${esc(file.id)}">
          <span class="cover-option-thumb">${thumb ? `<img src="${esc(thumb)}" data-drive-file-id="${isGoogleDriveRecord(file) ? esc(file.id) : ""}" alt="${esc(file.name)}" loading="lazy" />` : "IMG"}</span>
          <span class="cover-option-name">${esc(file.name)}</span>
          <span class="cover-option-path">${esc(path)}</span>
        </button>`;
        })
        .join("")
    : `<div class="cover-empty">Envie imagens para esta pasta ou subpasta para usar como capa.</div>`;
  coverPickerGrid.querySelectorAll(".cover-option").forEach((button) => {
    button.onclick = () => applyFolderCover(button.dataset.fileId);
  });
  coverModal.classList.add("active");
  hydrateDriveThumbnails(coverPickerGrid);
}

function getImagesForFolderTree(folderId) {
  const folderIds = new Set([folderId, ...getDescendantFolderIds(folderId)]);
  return files
    .filter(
      (file) =>
        !file.deletedAt &&
        matchesAccountView(file) &&
        (file.fileType === "image" ||
          (file.fileType === "video" && mediaThumbUrl(file))) &&
        folderIds.has(file.folderId),
    )
    .sort(comparePageFiles);
}

async function applyFolderCover(fileId) {
  const target = videoToCover || folderToCover;
  if (!target || !fileId) return;
  const file = files.find((item) => item.id === fileId);
  try {
    await updateDoc(
      doc(db, videoToCover ? "vault_files" : "vault_folders", target.id),
      {
        coverFileId: fileId,
        customCover: null,
      },
    );
    addHistory(`Capa: ${target.name}`);
    showToast(
      file ? `Capa definida: ${file.name}` : "Capa definida",
      "success",
    );
    closeFolderCoverPicker();
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

async function clearFolderCover() {
  const target = videoToCover || folderToCover;
  if (!target) return;
  try {
    await updateDoc(
      doc(db, videoToCover ? "vault_files" : "vault_folders", target.id),
      {
        coverFileId: null,
        customCover: null,
        coverTime: null,
      },
    );
    addHistory(`Capa removida: ${target.name}`);
    showToast("Capa removida", "success");
    closeFolderCoverPicker();
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

function closeFolderCoverPicker() {
  coverModal.classList.remove("active");
  coverPickerGrid.innerHTML = "";
  folderToCover = null;
  videoToCover = null;
}

$("coverUpload").onchange = async (event) => {
  const target = videoToCover || folderToCover;
  const collectionName = videoToCover ? "vault_files" : "vault_folders";
  const upload = event.target.files[0];
  if (!upload || !target) return;
  const url = URL.createObjectURL(upload);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    await updateDoc(doc(db, collectionName, target.id), {
      customCover: collectionName === "vault_folders"
        ? captureShelfCover(image)
        : captureCover(image),
      coverFileId: null,
    });
    closeFolderCoverPicker();
    showToast("Capa atualizada", "success");
  } catch (error) {
    showToast(`Nao foi possivel usar esta imagem: ${error.message}`, "error");
  } finally {
    URL.revokeObjectURL(url);
  }
};

closeCoverModal.onclick = closeFolderCoverPicker;
clearFolderCoverBtn.onclick = clearFolderCover;
coverModal.onclick = (e) => {
  if (e.target === coverModal) closeFolderCoverPicker();
};
folderActionsClose.onclick = closeFolderActionsModal;
$("folderActionNewTab").onclick = () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder) openDirectoryTab(folder.id);
};
folderActionPin.onclick = () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  togglePinnedFolder(folder);
};
folderActionRename.onclick = async () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder) await renameFolder(folder);
};
folderActionTags.onclick = async () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder) await editFolderTags(folder);
};
$("folderActionPrivate").onclick = () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder) void privateVaultUI.protect("vault_folders", folder.id);
};
folderActionDelete.onclick = async () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder) await deleteFolder(folder.id, folder.name);
};
folderActionsModal.onclick = (e) => {
  if (e.target === folderActionsModal) closeFolderActionsModal();
};
function isLibraryItemDrag(event) {
  return [...(event.dataTransfer?.types || [])].some((type) =>
    type === FILE_DRAG_TYPE || type === FOLDER_DRAG_TYPE,
  );
}

function attachFolderInteractions(el, folderId) {
  const openMenu = (event) => {
    const folder = getFolder(folderId);
    if (!folder) return;
    event.preventDefault();
    openFolderActionsModal(folder);
  };
  el.addEventListener("contextmenu", openMenu);
  el.addEventListener("keydown", (event) => {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) openMenu(event);
  });
  el.draggable = true;
  el.addEventListener("dragstart", (event) => {
    if (!event.dataTransfer) return;
    event.dataTransfer.setData(FOLDER_DRAG_TYPE, folderId);
    event.dataTransfer.effectAllowed = "move";
    el.classList.add("is-dragging");
    document.body.classList.add("dragging-library-files");
    document.body.dataset.dragCount = "1";
    libraryPaneView?.startDrag(el);
  });
  attachFolderDrop(el, folderId);
}

function attachFolderDrop(el, folderId) {
  el.addEventListener("dragover", (event) => {
    if (!isLibraryItemDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    el.classList.add("drop-target");
  });
  el.addEventListener("dragleave", (event) => {
    if (!el.contains(event.relatedTarget)) el.classList.remove("drop-target");
  });
  el.addEventListener("drop", (event) => {
    if (!isLibraryItemDrag(event)) return;
    event.preventDefault();
    event.stopPropagation();
    el.classList.remove("drop-target");
    receiveLibraryDrop(event, normalizeFolderId(folderId));
  });
}

function dropOnLibraryTab(event, id) {
  const tab = libraryTabs.find(id);
  if (tab) receiveLibraryDrop(event, tab.folderId);
}

function queueLibraryMutation(work) {
  const run = () => navigator.locks
    ? navigator.locks.request("vault-library-move", work)
    : work();
  const job = libraryMoveQueue.then(run);
  libraryMoveQueue = job.then(() => undefined, () => undefined);
  return job;
}

function receiveLibraryDrop(event, folderId) {
  if (!isLibraryFolderAvailable(folderId)) {
    showToast("A pasta de destino não está disponível.", "error");
    return;
  }
  const folder = [...event.dataTransfer.types].includes(FOLDER_DRAG_TYPE)
    ? event.dataTransfer.getData(FOLDER_DRAG_TYPE)
    : "";
  let payload = { kind: "folder", ids: [folder] };
  if (!folder) {
    try {
      const ids = JSON.parse(event.dataTransfer.getData(FILE_DRAG_TYPE) || "[]");
      if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && id))
        throw new Error("Identificadores inválidos");
      const fallback = event.dataTransfer.getData("text/plain");
      payload = { kind: "file", ids: ids.length ? ids : [fallback].filter(Boolean) };
    } catch {
      showToast("Não foi possível identificar os itens arrastados.", "error");
      return;
    }
  }
  if (!payload.ids.length) return;
  const destination = toLocalFolderId(folderId);
  const run = () => moveLibraryCatalogItems(db, payload, destination, createLibraryTransfer());
  const report = async () => {
    const { movedIds, errors } = await queueLibraryMutation(run);
    if (!movedIds.length && !errors.length) return;
    const count = movedIds.length === 1 ? "1 item movido" : movedIds.length + " itens movidos";
    const heading = describeLibraryLocation(folderId).title;
    if (movedIds.length) {
      for (const tab of libraryTabs.tabs) {
        if (!tab.selectedIds.size) continue;
        for (const id of movedIds) tab.selectedIds.delete(id);
        if (!tab.selectedIds.size) tab.selectMode = false;
      }
      addHistory(count + " para " + heading);
      renderGrid();
    }
    if (errors.length) showToast((movedIds.length ? count + ". " : "") + errors.join(" "), "error");
    else showToast(count + " para “" + heading + "”.", "success");
  };
  void report().catch((error) =>
    showToast("Não foi possível mover os itens. " + error.message, "error"),
  );
}

document.addEventListener("dragend", () => {
  document.body.classList.remove("dragging-library-files");
  delete document.body.dataset.dragCount;
  document.querySelectorAll(".drop-target,.is-dragging").forEach((el) =>
    el.classList.remove("drop-target", "is-dragging"),
  );
  if (libraryPaneView?.endDrag()) renderGrid();
});

async function renameFolder(folder) {
  const name = await openTextDialog({
    title: "Renomear pasta",
    label: "Nome da pasta",
    value: folder.name || "",
    maxlength: FOLDER_NAME_LIMIT,
    required: true,
  });
  if (name === null) return;
  const clean = name.trim();
  if (!clean) {
    showToast("Nome vazio", "error");
    return;
  }
  try {
    const slot = recordAccountSlot(folder);
    if (folder.driveFolderId && slot !== "legacy") {
      if (!driveManager?.isConnected(slot))
        throw new Error(
          `Conecte ${slot.toUpperCase()} para renomear a pasta no Drive`,
        );
      await driveManager.updateName(slot, folder.driveFolderId, clean);
    }
    await updateDoc(doc(db, "vault_folders", folder.id), { name: clean });
    addHistory(`Pasta renomeada: ${folder.name} -> ${clean}`);
    syncLegacyFolderPath();
    renderBreadcrumb();
    renderFolderBreadcrumb();
    showToast("Pasta renomeada", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

// ??? Favorites ????????????????????????????????????????????
async function toggleFavorite(file) {
  try {
    await updateDoc(doc(db, "vault_files", file.id), {
      favorite: !file.favorite,
    });
    showToast(
      file.favorite ? "Removido dos favoritos" : "Adicionado aos favoritos",
      "success",
    );
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

// ??? Select mode ??????????????????????????????????????????
function enterSelectMode() {
  libraryTabs.active.selectMode = true;
  navState.viewMode = "grid";
  setViewButtonState("grid");
  $("viewSelect").classList.add("active");
  renderGrid();
}
function exitSelectMode() {
  libraryTabs.active.selectMode = false;
  libraryTabs.active.selectedIds.clear();
  $("viewSelect").classList.remove("active");
  updateBulkBar();
  renderGrid();
}

function toggleSelect(fileId) {
  if (libraryTabs.active.selectedIds.has(fileId)) libraryTabs.active.selectedIds.delete(fileId);
  else libraryTabs.active.selectedIds.add(fileId);
  updateBulkBar();
  // Re-render only the affected card
  renderGrid();
}

function updateBulkBar() {
  const n = libraryTabs.active.selectedIds.size;
  if (!libraryTabs.active.selectMode) {
    bulkBar.style.display = "none";
    return;
  }
  bulkBar.style.display = "flex";
  bulkCount.textContent = `${n} selecionado${n > 1 ? "s" : ""}`;
}

function getVisibleSelectableFiles() {
  const tab = libraryTabs.active;
  const gallery = libraryPaneView?.get(tab.id)?.grid;
  if (gallery?.classList.contains("artist-gallery") && gallery.dataset.layout === "justified")
    return lightboxFiles.filter((file) => !file.deletedAt);
  return lightboxFiles.slice(0, tab.visibleLimit).filter((file) => !file.deletedAt);
}

$("viewSelect").onclick = () => {
  if (libraryTabs.active.selectMode) exitSelectMode();
  else enterSelectMode();
};
$("bulkCancelBtn").onclick = exitSelectMode;
$("bulkSelectAllBtn").onclick = () => {
  getVisibleSelectableFiles().forEach((f) => libraryTabs.active.selectedIds.add(f.id));
  updateBulkBar();
  renderGrid();
};

$("bulkSelectMediaBtn").onclick = () => {
  getVisibleSelectableFiles()
    .filter((f) => f.fileType === "image" || f.fileType === "video")
    .forEach((f) => libraryTabs.active.selectedIds.add(f.id));
  updateBulkBar();
  renderGrid();
};
$("bulkSelectMonthBtn").onclick = () => {
  const now = new Date();
  getVisibleSelectableFiles()
    .filter((f) => {
      const d = fileDate(f);
      return (
        d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
      );
    })
    .forEach((f) => libraryTabs.active.selectedIds.add(f.id));
  updateBulkBar();
  renderGrid();
};
$("bulkDownloadBtn").onclick = async () => {
  const selected = files.filter(
    (f) =>
      libraryTabs.active.selectedIds.has(f.id) &&
      !f.deletedAt &&
      (f.url || isGoogleDriveRecord(f)),
  );
  let prepared = 0;
  for (const file of selected) {
    if (await downloadStoredFile(file, { bulk: true })) prepared++;
  }
  if (prepared === selected.length)
    showToast(`${prepared} download(s) preparado(s)`, "success");
  else
    showToast(`Downloads preparados: ${prepared} de ${selected.length}`, "error");
};

$("bulkDeleteBtn").onclick = async () => {
  const ids = [...libraryTabs.active.selectedIds];
  if (!ids.length) return;
  const confirmed = await openConfirmDialog({
    title: "Mover para lixeira",
    message: `Mover ${ids.length} arquivo(s) para a lixeira?`,
    confirmText: "Mover",
    danger: true,
  });
  if (!confirmed) return;
  for (const id of ids) {
    try {
      await updateDoc(doc(db, "vault_files", id), {
        deletedAt: serverTimestamp(),
      });
    } catch {}
  }
  libraryTabs.active.selectedIds.clear();
  exitSelectMode();
  showToast(`${ids.length} arquivo(s) enviado(s) para a lixeira`, "success");
};

$("bulkMoveBtn").onclick = () => {
  const accountSlots = new Set(
    files.filter((file) => libraryTabs.active.selectedIds.has(file.id)).map(recordAccountSlot),
  );
  if (accountSlots.size > 1) {
    showToast("Mova em lote apenas arquivos da mesma conta", "error");
    return;
  }
  bulkMoveMode = true;
  fileToMove = null;
  moveFileName.textContent = `${libraryTabs.active.selectedIds.size} arquivo(s) selecionado(s)`;
  renderMoveFolderList();
  moveModal.classList.add("active");
};

$("bulkFavBtn").onclick = async () => {
  const ids = [...libraryTabs.active.selectedIds];
  for (const id of ids) {
    try {
      await updateDoc(doc(db, "vault_files", id), { favorite: true });
    } catch {}
  }
  libraryTabs.active.selectedIds.clear();
  exitSelectMode();
  showToast(`${ids.length} arquivo(s) favoritado(s)`, "success");
};

async function bulkEditSelected() {
  const ids = [...libraryTabs.active.selectedIds];
  if (!ids.length) {
    showToast("Selecione arquivos primeiro", "error");
    return;
  }
  const values = await openFieldsDialog({
    title: "Editar selecionados",
    confirmText: "Aplicar",
    fields: [
      {
        name: "tags",
        label: "Adicionar etiquetas",
        type: "tags",
        pickerTitle: "Adicionar etiquetas",
        pickerContext: `${ids.length} arquivo(s) selecionado(s)`,
      },
      {
        name: "priority",
        label: "Prioridade",
        type: "select",
        value: "",
        options: [
          { value: "", label: "Nao alterar" },
          { value: "normal", label: "Normal" },
          { value: "important", label: "Importante" },
          { value: "critical", label: "Critica" },
        ],
      },
      {
        name: "description",
        label: "Descricao",
        type: "textarea",
        rows: 3,
        placeholder: "Vazio nao altera",
      },
    ],
  });
  if (!values) return;
  const { tags, priority, description } = values;
  const tagsToAdd = normalizeTagEntries(tags);
  const cleanPriority = ["normal", "important", "critical"].includes(
    priority.trim(),
  )
    ? priority.trim()
    : "";
  for (const id of ids) {
    const file = files.find((f) => f.id === id);
    if (!file) continue;
    const patch = {};
    if (tagsToAdd.length) patch.tags = mergeTagEntries(file.tags, tagsToAdd);
    if (cleanPriority) patch.priority = cleanPriority;
    if (description.trim()) patch.description = description.trim();
    if (Object.keys(patch).length) {
      try {
        await updateDoc(doc(db, "vault_files", id), patch);
      } catch {}
    }
  }
  addHistory(`Edicao em lote: ${ids.length} item(s)`);
  showToast("Edicao em lote aplicada", "success");
}

function showFileInfo(file) {
  const rows = [
    ["Nome", file.name || ""],
    ["Tipo", file.fileType || ""],
    ["Tamanho", fmtSize(file.size)],
    ["Pasta", getFolderPathLabel(file.folderId) || "Raiz"],
    ["Conta", accountBadge(file)],
    [
      "Provedor",
      isGoogleDriveRecord(file) ? "Google Drive" : file.provider || "Legado",
    ],
    ["Prioridade", file.priority || "normal"],
    ["Favorito", file.favorite ? "Sim" : "Nao"],
    [
      "Resolucao",
      file.width && file.height ? `${file.width} x ${file.height}` : "-",
    ],
    ["Data", file.eventDate || formatDateValue(file.createdAt)],
    ["Etiquetas", normalizeTags(file.tags).join(", ") || "-"],
    ["Descricao", file.description || "-"],
    ["Link", isGoogleDriveRecord(file) ? driveViewUrl(file) : file.url || "-"],
  ];
  infoModalBody.innerHTML = rows
    .map(
      ([k, v]) =>
        `<div class="info-key">${esc(k)}</div><div class="info-value">${esc(v)}</div>`,
    )
    .join("");
  infoModal.classList.add("active");
}

async function exportData(format) {
  if (format === "json") {
    const records = (await allRecords(db)).filter(
      (r) => r.collection !== "vault_sync",
    );
    const payload = {
      version: 3,
      schemaVersion: SCHEMA_VERSION,
      activeScope: activeAccountView,
      exportedAt: new Date().toISOString(),
      records: records.map((r) => ({
        ...r,
        data:
          r.collection === "vault_files"
            ? normalizeFile(r.data)
            : r.collection === "vault_folders"
              ? normalizeFolder(r.data)
              : r.data,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download =
      "vault-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(
      "Backup de metadados e murais exportado. Os arquivos originais continuam no Drive.",
      "success",
    );
    return;
  }
  const activeFolders = folders.map((f) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId || null,
    coverFileId: f.coverFileId || null,
    tags: normalizeTagEntries(f.tags),
    accountSlot: f.accountSlot || "",
    driveFolderId: f.driveFolderId || "",
    createdAt: f.createdAt || null,
  }));
  const activeFiles = files.map((f) => ({
    id: f.id,
    name: f.name,
    fileType: f.fileType,
    mimeType: f.mimeType || "",
    size: f.size || 0,
    width: f.width || null,
    height: f.height || null,
    folder: getFolderPathLabel(f.folderId) || "Raiz",
    folderId: f.folderId || null,
    favorite: !!f.favorite,
    priority: f.priority || "normal",
    tags: normalizeTags(f.tags).join("; "),
    description: f.description || "",
    url: f.url || "",
    cloudPublicId: f.cloudPublicId || "",
    provider: f.provider || (f.cloudPublicId ? "cloudinary" : "url"),
    accountSlot: f.accountSlot || "",
    driveFileId: f.driveFileId || "",
    driveWebViewLink: f.driveWebViewLink || "",
    driveWebContentLink: f.driveWebContentLink || "",
    driveThumbnailLink: f.driveThumbnailLink || "",
    legacyUrl: f.legacyUrl || "",
    legacyCloudPublicId: f.legacyCloudPublicId || "",
    contentHash: f.contentHash || "",
    eventDate: f.eventDate || "",
    photoDateSource: f.photoDateSource || "",
    isScreenshot: !!f.isScreenshot,
    suggestedAlbumKey: f.suggestedAlbumKey || "",
    suggestedAlbumLabel: f.suggestedAlbumLabel || "",
    photoMetadataStatus: f.photoMetadataStatus || "",
    dueDate: f.dueDate || "",
    customFields: f.customFields || {},
    notes: normalizeNotes(f.notes),
    deleted: !!f.deletedAt,
    deletedAt: f.deletedAt || null,
    createdAt: f.createdAt || null,
  }));
  if (format === "csv") {
    const rows = [
      [
        "id",
        "name",
        "type",
        "size",
        "folder",
        "favorite",
        "priority",
        "tags",
        "description",
        "url",
        "deleted",
      ],
      ...activeFiles.map((f) => [
        f.id,
        f.name,
        f.fileType,
        f.size,
        f.folder,
        f.favorite,
        f.priority,
        f.tags,
        f.description,
        f.url,
        f.deleted,
      ]),
    ];
    downloadText(
      "vault-export.csv",
      rows.map((row) => row.map(csvCell).join(",")).join("\n"),
      "text/csv",
    );
  } else {
    downloadText(
      "vault-export.json",
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          folders: activeFolders,
          files: activeFiles,
        },
        null,
        2,
      ),
      "application/json",
    );
  }
  showToast("Exportacao gerada", "success");
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function startSlideshow() {
  const media = lightboxFiles.filter(
    (f) => !f.deletedAt && (f.fileType === "image" || f.fileType === "video"),
  );
  if (!media.length) {
    showToast("Nenhuma foto ou video visivel", "error");
    return;
  }
  stopSlideshow(false);
  lightboxFiles = media;
  openLightbox(media[0]);
  slideshowTimer = setInterval(() => {
    if (!lightbox.classList.contains("active")) {
      stopSlideshow(false);
      return;
    }
    const next =
      lightboxIndex + 1 >= lightboxFiles.length ? 0 : lightboxIndex + 1;
    openLightbox(lightboxFiles[next]);
  }, 5000);
  showToast("Apresentacao iniciada", "success");
}

function stopSlideshow(notify = true) {
  if (slideshowTimer) clearInterval(slideshowTimer);
  slideshowTimer = null;
  if (notify) showToast("Apresentacao parada");
}

function formatDateValue(value) {
  const d = value?.toDate
    ? value.toDate()
    : value?.seconds
      ? new Date(value.seconds * 1000)
      : value
        ? new Date(value)
        : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : "-";
}
// ??? Move Modal ???????????????????????????????????????????
function openMoveModal(file) {
  bulkMoveMode = false;
  fileToMove = file;
  moveFileName.textContent = file.name;
  renderMoveFolderList();
  moveModal.classList.add("active");
}

function renderMoveFolderList() {
  moveFolderList.innerHTML = "";
  const currentFolderId = bulkMoveMode ? null : fileToMove?.folderId || null;

  // Opcao: Raiz
  const rootItem = document.createElement("div");
  rootItem.className =
    "move-folder-item" + (!currentFolderId && !bulkMoveMode ? " current" : "");
  rootItem.innerHTML = `
    <span class="move-folder-icon">${icon("Folder")}</span>
    <span class="move-folder-name">Raiz - Todos os Arquivos</span>
    ${!currentFolderId && !bulkMoveMode ? '<span class="move-current-badge">atual</span>' : ""}`;
  if (!currentFolderId && !bulkMoveMode) {
    rootItem.style.opacity = "0.4";
    rootItem.style.cursor = "default";
  } else {
    rootItem.onclick = () =>
      bulkMoveMode ? bulkMoveTo(null) : moveFileTo(null);
  }
  moveFolderList.appendChild(rootItem);

  // Renderiza arvore de pastas recursiva
  renderMoveTree(null, 0, currentFolderId);

  if (folders.length === 0) {
    moveFolderList.innerHTML += `<p class="move-empty">Nenhuma pasta criada ainda.</p>`;
  }
}

function renderMoveTree(parentId, depth, currentFolderId) {
  const sourceFiles = bulkMoveMode
    ? files.filter((file) => libraryTabs.active.selectedIds.has(file.id))
    : [fileToMove].filter(Boolean);
  const sourceSlot = sourceFiles.length
    ? recordAccountSlot(sourceFiles[0])
    : "legacy";
  const children = folders.filter(
    (f) =>
      (f.parentId || null) === parentId &&
      (recordAccountSlot(f) === sourceSlot ||
        folderAccounts(f).includes(sourceSlot)),
  );
  children.forEach((f) => {
    const isCurrent = f.id === currentFolderId;
    const item = document.createElement("div");
    item.className = "move-folder-item" + (isCurrent ? " current" : "");
    item.style.paddingLeft = 14 + depth * 20 + "px";
    item.innerHTML = `
      <span class="move-folder-icon">${icon("Folder")}</span>
      <span class="move-folder-name">${esc(f.name)}</span>
      ${isCurrent ? '<span class="move-current-badge">atual</span>' : ""}`;
    if (isCurrent) {
      item.style.opacity = "0.4";
      item.style.cursor = "default";
    } else {
      item.onclick = () => (bulkMoveMode ? bulkMoveTo(f.id) : moveFileTo(f.id));
    }
    moveFolderList.appendChild(item);
    renderMoveTree(f.id, depth + 1, currentFolderId);
  });
}

async function moveFileTo(targetFolderId) {
  if (!fileToMove) return;
  try {
    await moveStoredFileTo(fileToMove, targetFolderId);
    await updateDoc(doc(db, "vault_files", fileToMove.id), {
      folderId: targetFolderId,
    });
    const destName = targetFolderId
      ? folders.find((f) => f.id === targetFolderId)?.name || "pasta"
      : "Raiz";
    showToast(`Movido para "${destName}"`, "success");
    moveModal.classList.remove("active");
    fileToMove = null;
  } catch (e) {
    showToast("Erro ao mover: " + e.message, "error");
  }
}

async function bulkMoveTo(targetFolderId) {
  const ids = [...libraryTabs.active.selectedIds];
  for (const id of ids) {
    try {
      const file = fileById.get(id);
      if (!file) continue;
      await moveStoredFileTo(file, targetFolderId);
      await updateDoc(doc(db, "vault_files", id), { folderId: targetFolderId });
    } catch (error) {
      console.warn(`Falha ao mover ${id}`, error);
    }
  }
  const destName = targetFolderId
    ? folders.find((f) => f.id === targetFolderId)?.name || "pasta"
    : "Raiz";
  showToast(`${ids.length} arquivo(s) movido(s) para "${destName}"`, "success");
  moveModal.classList.remove("active");
  bulkMoveMode = false;
  libraryTabs.active.selectedIds.clear();
  exitSelectMode();
}

$("closeMoveModal").onclick = () => {
  moveModal.classList.remove("active");
  fileToMove = null;
  bulkMoveMode = false;
};

// ??? New folder ???????????????????????????????????????????
function openFolderCreateDialog(parentId = navState.folderId) {
  pendingFolderParentId = normalizeFolderId(parentId);
  const parent =
    pendingFolderParentId === ROOT_ID ? null : getFolder(pendingFolderParentId);
  if (folderModalTitle)
    folderModalTitle.textContent = parent ? "Nova subpasta" : "Nova pasta";
  if (folderModalContext)
    folderModalContext.textContent = parent
      ? `Ela será criada dentro de “${parent.name || "Pasta"}”.`
      : "Crie uma pasta principal para o seu acervo.";
  const inheritedSlot = parent
    ? folderAccounts(parent).includes(activeAccountView)
      ? activeAccountView
      : recordAccountSlot(parent)
    : "";
  folderAccountField.hidden = !!parent;
  const accountSlots = (driveManager?.getAccounts() || []).map(
    (account) => account.slot,
  );
  if (!accountSlots.length) accountSlots.push("ac1");
  folderAccountSelect.innerHTML = accountSlots
    .map(
      (slot) =>
        `<option value="${slot}">${esc(accountLabel(slot))}${driveManager?.isConnected(slot) ? " ✓" : ""}</option>`,
    )
    .join("");
  folderAccountSelect.value =
    inheritedSlot !== "legacy" && inheritedSlot
      ? inheritedSlot
      : activeAccountView !== "all"
        ? activeAccountView
        : accountSlots[0];
  folderNameInput.value = "";
  const availableSlots = parent ? folderAccounts(parent) : accountSlots;
  $("folderAccountChoices").innerHTML = availableSlots
    .map(
      (slot) =>
        `<label><input type="checkbox" value="${slot}"${slot === folderAccountSelect.value || parent ? " checked" : ""}>${esc(accountLabel(slot))}</label>`,
    )
    .join("");
  updateFolderDestinationPreview();
  folderModal.classList.add("active");
  setTimeout(() => folderNameInput.focus(), 100);
}

async function moveStoredFileTo(file, targetFolderId, moveRemote) {
  const sourceSlot = recordAccountSlot(file);
  const targetFolder = targetFolderId ? getFolder(targetFolderId) : null;
  const targetSlot = targetFolder
    ? folderAccounts(targetFolder).includes(sourceSlot)
      ? sourceSlot
      : recordAccountSlot(targetFolder)
    : sourceSlot;
  if (targetSlot !== sourceSlot)
    throw new Error(
      `Nao e possivel mover diretamente de ${accountBadge(file)} para ${accountBadge(targetFolder)}`,
    );
  if (!isGoogleDriveRecord(file)) return;
  if (!driveManager?.isConnected(sourceSlot))
    throw new Error(`Conecte ${sourceSlot.toUpperCase()} para mover o arquivo`);
  const targetDriveParent = targetFolder
    ? await ensureFolderOnDrive(targetFolder, sourceSlot)
    : await driveManager.ensureRootFolder(sourceSlot);
  if (moveRemote) return moveRemote(sourceSlot, file.driveFileId, targetDriveParent);
  await driveManager.moveFile(sourceSlot, file.driveFileId, targetDriveParent);
}

function folderMoveSlots(folder) {
  return new Set([recordAccountSlot(folder), ...folderAccounts(folder),
    ...Object.keys(normalizeFolder(folder).driveFolderIds)]);
}

function validateLibraryTransfer(kind, source, target) {
  if (!target) return;
  const slots = folderAccounts(target);
  if (!slots.length) slots.push(recordAccountSlot(target));
  const required = kind === "folder" ? folderMoveSlots(source) : [recordAccountSlot(source)];
  for (const slot of required) {
    if (!slots.includes(slot))
      throw new Error("O destino não está vinculado à conta de origem de “" + source.name + "”.");
  }
}

async function moveRemoteLibraryItem(slot, id, parent, logUndo, destinationListings) {
  if (!driveManager?.isConnected(slot))
    throw new Error("Reconecte " + slotTag(slot) + " para mover o item no Drive.");
  const item = await driveManager.getMetadata(slot, id, "id,name,parents,trashed,capabilities(canMoveItemWithinDrive)");
  const previousParent = item.parents?.[0];
  if (item.trashed || item.parents?.length !== 1)
    throw new Error("Não foi possível verificar a pasta de origem no Drive.");
  if (previousParent === parent) return;
  if (item.capabilities?.canMoveItemWithinDrive === false)
    throw new Error("O Drive não permite mover “" + item.name + "”.");
  const comparable = (name) => String(name || "").trim().normalize("NFC").toLocaleLowerCase("pt-BR");
  const key = slot + "/" + parent;
  if (!destinationListings.has(key)) {
    destinationListings.set(key, await driveManager.listFolderChildren(slot, parent, { names: true }));
  }
  const children = destinationListings.get(key);
  if (children.some((child) => child.id !== id && comparable(child.name) === comparable(item.name)))
    throw new Error("Já existe um item chamado “" + item.name + "” no destino do Drive.");
  logUndo(async () => {
    const latest = await driveManager.getMetadata(slot, id, "id,parents");
    if (latest.parents?.length === 1 && latest.parents[0] === previousParent) return;
    if (latest.parents?.length !== 1 || latest.parents[0] !== parent)
      throw new Error("A pasta do item mudou durante a transferência.");
    await driveManager.moveFile(slot, id, previousParent, { expectedParent: parent });
    destinationListings.delete(key);
  });
  await driveManager.moveFile(slot, id, parent, { expectedParent: previousParent });
  children.push(item);
}

async function transferLibraryItem(kind, source, target, logUndo, moveRemote) {
  validateLibraryTransfer(kind, source, target);
  const transfer = (slot, id, parent) => moveRemote(slot, id, parent, target, logUndo);
  if (kind === "file") {
    await moveStoredFileTo(source, target?.id || null, transfer);
    return;
  }
  const mappings = Object.entries(normalizeFolder(source).driveFolderIds)
    .filter(([, id]) => id);
  for (const [slot, id] of mappings) {
    if (!isDriveAccountSlot(slot) || !driveManager?.isConnected(slot))
      throw new Error("Conecte todas as contas vinculadas à pasta antes de movê-la.");
    const parent = target ? await ensureFolderOnDrive(target, slot)
      : await driveManager.ensureRootFolder(slot);
    await transfer(slot, id, parent);
  }
}

function createLibraryTransfer() {
  const destinationListings = new Map();
  const expectedParents = new Map();
  const moveRemote = async (slot, id, parent, target, undo) => {
    await moveRemoteLibraryItem(slot, id, parent, undo, destinationListings);
    if (target) expectedParents.set(slot, parent);
  };
  return {
    move: (kind, source, target, undo) => transferLibraryItem(kind, source, target, undo, moveRemote),
    validate(kind, source, target) {
      validateLibraryTransfer(kind, source, target);
      if (!target) return;
      const { driveFolderIds } = normalizeFolder(target);
      for (const [slot, parent] of expectedParents) {
        if (driveFolderIds[slot] !== parent)
          throw new Error("O destino mudou no Drive durante a transferência.");
      }
    },
  };
}

async function copyFileToAnotherAccount(file, move = false) {
  const sourceSlot = recordAccountSlot(file);
  if (!driveManager?.isConnected(sourceSlot)) {
    showToast(
      `${slotTag(sourceSlot)} não está disponível. Reconecte a conta de origem antes de copiar.`,
      "error",
    );
    openAccountsModal();
    return;
  }
  const targetOptions = (driveManager?.getAccounts() || [])
    .map((account) => account.slot)
    .filter((slot) => slot !== sourceSlot)
    .map((slot) => ({
      value: slot,
      label: `${accountFullLabel(slot)} · ${driveManager.isConnected(slot) ? "disponível" : "reconectar"}`,
    }));
  const values = await openFieldsDialog({
    title: `${move ? "Mover" : "Copiar"} “${file.name}”`,
    confirmText: "Escolher pasta",
    fields: [
      {
        name: "targetSlot",
        label: "Conta de destino",
        type: "select",
        value: targetOptions[0]?.value || "",
        options: targetOptions,
      },
      {
        name: "deleteOriginal",
        label: "Excluir o original somente depois que a cópia for concluída",
        type: "checkbox",
        value: move,
      },
    ],
  });
  if (!values?.targetSlot) return;
  const targetSlot = values.targetSlot;
  if (!driveManager.isConnected(targetSlot)) {
    showToast(
      `${slotTag(targetSlot)} não está disponível. Reconecte ${driveManager.getAccount(targetSlot)?.email || "a conta de destino"} e tente novamente.`,
      "error",
    );
    openAccountsModal();
    return;
  }
  const folderOptions = [
    { value: "", label: "VAULT / Raiz" },
    ...folders
      .filter((folder) => recordAccountSlot(folder) === targetSlot)
      .map((folder) => ({
        value: folder.id,
        label: `VAULT / ${getFolderPathLabel(folder.id)}`,
      })),
  ];
  const folderChoice = await openFieldsDialog({
    title: "Escolher pasta de destino",
    confirmText: "Revisar cópia",
    fields: [
      {
        name: "targetFolderId",
        label: accountFullLabel(targetSlot),
        type: "select",
        value: "",
        options: folderOptions,
      },
    ],
  });
  if (!folderChoice) return;
  const targetFolderId = folderChoice.targetFolderId || null;
  const duplicate = files.find(
    (existing) =>
      !existing.deletedAt &&
      existing.id !== file.id &&
      recordAccountSlot(existing) === targetSlot &&
      (existing.folderId || null) === targetFolderId &&
      ((file.contentHash && existing.contentHash === file.contentHash) ||
        ((existing.name || "").toLowerCase() ===
          (file.name || "").toLowerCase() &&
          Number(existing.size || 0) === Number(file.size || 0))),
  );
  const destination = formatDriveDestination(targetSlot, targetFolderId);
  const confirmed = await openConfirmDialog({
    title: duplicate
      ? "Possível duplicado no destino"
      : "Confirmar cópia entre contas",
    message: `${duplicate ? `Já existe “${duplicate.name}” no destino. ` : ""}Origem: ${formatDriveDestination(sourceSlot, file.folderId || null)}. Destino: ${destination}.${values.deleteOriginal ? " O original será excluído somente após a cópia ser confirmada pelo Drive." : " O original será preservado."}`,
    confirmText: duplicate ? "Copiar mesmo assim" : "Copiar arquivo",
    danger: !!values.deleteOriginal,
  });
  if (!confirmed) return;
  await executeCopyFileAcrossAccounts(file, {
    sourceSlot,
    targetSlot,
    targetFolderId,
    deleteOriginal: !!values.deleteOriginal,
  });
}

async function executeCopyFileAcrossAccounts(file, options) {
  const { sourceSlot, targetSlot, targetFolderId, deleteOriginal } = options;
  const itemEl = document.createElement("div");
  itemEl.className = "upload-item";
  itemEl.dataset.status = "active";
  itemEl.dataset.activityType = "copy";
  itemEl.dataset.cancellable = "true";
  itemEl.innerHTML = `<div class="upload-item-top"><div class="upload-item-name"><span class="account-badge">${slotTag(sourceSlot)}→${slotTag(targetSlot)}</span> ${esc(file.name)}</div></div><div class="upload-item-destination">Destino: ${esc(formatDriveDestination(targetSlot, targetFolderId))}</div><div class="upload-item-bar-wrap"><div class="upload-item-bar" style="width:0%"></div></div><div class="upload-item-status">Baixando da conta de origem...</div>`;
  uploadList.appendChild(itemEl);
  updateActivityCenter();
  const bar = itemEl.querySelector(".upload-item-bar");
  const status = itemEl.querySelector(".upload-item-status");
  const copyController = new AbortController();
  const copyId = `copy:${crypto.randomUUID()}`;
  activeUploads.set(copyId, copyController);
  const cancelCopy = document.createElement("button");
  cancelCopy.type = "button";
  cancelCopy.className = "upload-cancel";
  cancelCopy.textContent = "Cancelar";
  cancelCopy.onclick = () => copyController.abort();
  itemEl.querySelector(".upload-item-top").append(cancelCopy);
  let copySaved = false;
  let transfer;
  let releaseBytes;
  const fingerprint = JSON.stringify([
    deleteOriginal ? "move" : "copy",
    sourceSlot,
    file.driveFileId,
    targetSlot,
    targetFolderId,
  ]);
  try {
    if (
      !driveManager.isConnected(sourceSlot) ||
      !driveManager.isConnected(targetSlot)
    )
      throw new Error("Uma das contas perdeu a conexão durante a cópia.");
    releaseBytes = await reserveTransferBytes(file.size, copyController.signal);
    transfer = await reserveTransfer(db, fingerprint, () =>
      driveManager.reserveFileId(targetSlot),
    );
    const original = await driveManager.findUploadedFile(
      sourceSlot,
      file.driveFileId,
    );
    const previousCopy = fileById.get(transfer.catalogId);
    if (!original && (!deleteOriginal || !previousCopy))
      throw new Error("O Drive não encontrou o arquivo original.");
    let metadata = transfer.resumed
      ? await driveManager.findUploadedFile(
          targetSlot,
          transfer.driveId,
          Number(original?.size || previousCopy?.size) || 0,
        )
      : null;
    if (!metadata) {
      if (!original)
        throw new Error("O Drive não encontrou a cópia de destino.");
      const source = {
        name: file.name || "arquivo",
        type: original.mimeType || file.mimeType || "application/octet-stream",
        size: Number(original.size),
      };
      if (!Number.isSafeInteger(source.size) || source.size <= 0)
        throw new Error("O Drive não informou o tamanho do arquivo original.");
      const targetFolder = targetFolderId ? getFolder(targetFolderId) : null;
      const driveParentId = targetFolder
        ? await ensureFolderOnDrive(targetFolder, targetSlot)
        : await driveManager.ensureRootFolder(targetSlot);
      status.textContent = "Enviando para a conta de destino...";
      metadata = await driveManager.uploadFile(
        targetSlot,
        source,
        driveParentId,
        {
          fileId: transfer.driveId,
          signal: copyController.signal,
          readChunk: (start, end) =>
            driveManager.getBlob(sourceSlot, file.driveFileId, true, {
              signal: copyController.signal,
              range: { start, end },
            }),
          onProgress: (loaded, total) => {
            const pct = total ? Math.round((loaded / total) * 100) : 0;
            bar.style.width = `${pct}%`;
            status.textContent = `Copiando · ${pct}%`;
          },
        },
      );
    }
    if (original) verifyDriveCopy(original, metadata);
    const { id: originalId, ...catalogMetadata } = file;
    const copiedRecord = {
      ...(deleteOriginal ? catalogMetadata : {}),
      name: file.name,
      provider: "google-drive",
      accountSlot: targetSlot,
      driveFileId: metadata.id,
      driveThumbnailLink: metadata.thumbnailLink || "",
      driveWebViewLink: metadata.webViewLink || "",
      driveWebContentLink: metadata.webContentLink || "",
      url: "",
      cloudPublicId: "",
      contentHash: file.contentHash || "",
      size: Number(metadata.size || file.size || 0),
      width: file.width || null,
      height: file.height || null,
      fileType: file.fileType || "document",
      mimeType: file.mimeType || metadata.mimeType || "",
      folderId: targetFolderId,
      favorite: !!file.favorite,
      tags: normalizeTagEntries(file.tags),
      description: file.description || "",
      priority: file.priority || "normal",
      eventDate: file.eventDate || "",
      photoDateSource: file.photoDateSource || "",
      isScreenshot: !!file.isScreenshot,
      dueDate: file.dueDate || "",
      customFields: file.customFields || {},
      notes: normalizeNotes(file.notes),
      rating: file.rating || 0,
      takenAt: file.takenAt || file.eventDate || file.createdAt,
      playbackPosition: file.playbackPosition || 0,
      copiedFromFileId: originalId,
      createdAt: deleteOriginal ? file.createdAt : serverTimestamp(),
    };
    if (!fileById.has(transfer.catalogId))
      await setDoc(doc(db, "vault_files", transfer.catalogId), copiedRecord);
    copySaved = true;
    cancelCopy.disabled = true;
    itemEl.dataset.cancellable = "false";
    if (copyController.signal.aborted)
      throw new DOMException(
        "Movimentação cancelada; o original foi preservado.",
        "AbortError",
      );
    if (deleteOriginal) {
      status.textContent = "Cópia confirmada. Excluindo o original...";
      await finalizeCopiedOriginalDeletion(
        file,
        sourceSlot,
        transfer.catalogId,
      );
    }
    await clearTransfer(db, transfer).catch(console.warn);
    itemEl.dataset.status = "complete";
    itemEl.classList.add("upload-complete");
    bar.style.width = "100%";
    status.textContent = deleteOriginal
      ? "Movido com segurança para a nova conta"
      : "Cópia concluída; original preservado";
    addHistory(
      `${deleteOriginal ? "Movido" : "Copiado"} ${slotTag(sourceSlot)} → ${slotTag(targetSlot)}: ${file.name}`,
    );
    showToast(`${file.name} copiado para ${slotTag(targetSlot)}`, "success");
  } catch (error) {
    if (error.name === "AbortError") {
      itemEl.dataset.status = "cancelled";
      itemEl.dataset.cancellable = "false";
      status.textContent = copySaved
        ? "Cancelado. A cópia foi salva e o original foi preservado."
        : "Cancelado. O original foi preservado.";
      return;
    }
    markActivityError(itemEl);
    if (copySaved && deleteOriginal) {
      status.innerHTML = `A cópia foi concluída. A movimentação ainda precisa ser finalizada. <button class="upload-retry" type="button">Finalizar movimentação</button>`;
      const retry = status.querySelector(".upload-retry");
      retry.onclick = async () => {
        retry.disabled = true;
        try {
          await finalizeCopiedOriginalDeletion(
            file,
            sourceSlot,
            transfer.catalogId,
          );
          await clearTransfer(db, transfer).catch(console.warn);
          itemEl.dataset.status = "complete";
          itemEl.classList.remove("upload-error");
          itemEl.classList.add("upload-complete");
          status.textContent = "Original excluído; movimentação concluída";
          updateActivityCenter();
        } catch (deleteError) {
          retry.disabled = false;
          markActivityError(itemEl);
          showToast(
            friendlyDriveError(
              deleteError,
              sourceSlot,
              driveManager.getAccount(sourceSlot)?.email,
              "excluir o original",
            ),
            "error",
          );
        }
      };
      showToast(
        "Cópia salva. Movimentação incompleta: " + error.message,
        "error",
      );
      updateActivityCenter();
      return;
    }
    const message = friendlyDriveError(
      error,
      targetSlot,
      driveManager.getAccount(targetSlot)?.email,
      "copiar o arquivo",
    );
    status.innerHTML = `${esc(message)} <button class="upload-retry" type="button">Tentar novamente</button>`;
    status.querySelector(".upload-retry").onclick = () => {
      itemEl.remove();
      executeCopyFileAcrossAccounts(file, options);
    };
    showToast(message, "error");
  } finally {
    releaseBytes?.();
    activeUploads.delete(copyId);
    cancelCopy.remove();
    updateActivityCenter();
  }
}

function verifyDriveCopy(original, copy) {
  const checksum =
    original.sha256Checksum && copy.sha256Checksum
      ? "sha256Checksum"
      : "md5Checksum";
  if (
    Number(original.size) !== Number(copy.size) ||
    (original[checksum] &&
      copy[checksum] &&
      original[checksum] !== copy[checksum])
  )
    throw new Error("A cópia no Drive difere do arquivo original.");
}

async function finalizeCopiedOriginalDeletion(file, sourceSlot, targetId) {
  const source = fileById.get(file.id);
  const target = fileById.get(targetId);
  if (
    !target ||
    target.deletedAt ||
    (source && (source.deletedAt || source.driveFileId !== file.driveFileId))
  )
    throw new Error(
      "Os registros mudaram. Confira a origem e a cópia na biblioteca.",
    );

  if (source) {
    const copy = await driveManager.findUploadedFile(
      recordAccountSlot(target),
      target.driveFileId,
    );
    if (!copy) throw new Error("O Drive não encontrou a cópia de destino.");
    const original = await driveManager.findUploadedFile(
      sourceSlot,
      source.driveFileId,
    );
    if (original) {
      verifyDriveCopy(original, copy);
      try {
        await driveManager.deleteFile(sourceSlot, source.driveFileId);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
  }
  await completeAccountMove(db, file.id, targetId);
  await localTextSearch.remove(file.id).catch(console.warn);
}

$("btnNewFolder").onclick = () => openFolderCreateDialog(ROOT_ID);
createSubfolderBtn?.addEventListener("click", () =>
  openFolderCreateDialog(navState.folderId),
);
$("cancelFolder").onclick = () => folderModal.classList.remove("active");
$("confirmFolder").onclick = createFolder;
folderNameInput.onkeydown = (e) => {
  if (e.key === "Enter") createFolder();
};
folderNameInput.addEventListener("input", updateFolderDestinationPreview);
folderAccountSelect.addEventListener("change", updateFolderDestinationPreview);

function updateFolderDestinationPreview() {
  if (!folderDestination) return;
  const parentId = toLocalFolderId(pendingFolderParentId);
  const parent = parentId ? getFolder(parentId) : null;
  const slot = parent ? recordAccountSlot(parent) : folderAccountSelect.value;
  const parentPath = parent ? getFolderPathLabel(parent.id) : "";
  const newName =
    folderNameInput.value.trim() || (parent ? "Nova subpasta" : "Nova pasta");
  const path = ["VAULT", parentPath, newName].filter(Boolean).join(" / ");
  folderDestination.innerHTML = `<strong>Destino:</strong> ${esc(accountFullLabel(slot))} / ${esc(path)}${parent ? "<br>Esta subpasta herdará a conta da pasta principal." : ""}`;
}

async function createFolder() {
  if (!db) {
    showToast("Configure as credenciais primeiro", "error");
    return;
  }
  const name = folderNameInput.value.trim();
  if (!name) return;
  const parentId = toLocalFolderId(pendingFolderParentId);
  const parent = parentId ? getFolder(parentId) : null;
  const accountSlot = parent
    ? folderAccounts(parent).includes(activeAccountView)
      ? activeAccountView
      : recordAccountSlot(parent)
    : folderAccountSelect.value;
  if (accountSlot === "legacy") {
    showToast(
      "Migre a pasta pai para o Drive antes de criar subpastas",
      "error",
    );
    return;
  }
  if (!driveManager?.isConnected(accountSlot)) {
    showToast(
      `Conecte ${accountSlot.toUpperCase()} antes de criar a pasta`,
      "error",
    );
    return;
  }
  try {
    const driveParentId = parent
      ? await ensureFolderOnDrive(parent, accountSlot)
      : await driveManager.ensureRootFolder(accountSlot);
    const driveFolder = await driveManager.createFolder(
      accountSlot,
      name,
      driveParentId,
    );
    await addDoc(collection(db, "vault_folders"), {
      name,
      parentId,
      tags: [],
      accountSlot,
      driveFolderId: driveFolder.id,
      homeAccountId: accountSlot,
      linkedAccountIds: [
        ...new Set([
          accountSlot,
          ...[
            ...$("folderAccountChoices").querySelectorAll("input:checked"),
          ].map((input) => input.value),
        ]),
      ],
      uploadPolicy: "active",
      createdAt: serverTimestamp(),
    });
    navState.expandedFolders.add(normalizeFolderId(pendingFolderParentId));
    folderModal.classList.remove("active");
    addHistory(`Pasta criada em ${accountSlot.toUpperCase()}: ${name}`);
    showToast(
      `Pasta "${name}" criada em ${accountSlot.toUpperCase()}`,
      "success",
    );
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function ensureFolderOnDrive(folder, targetSlot = "") {
  if (!folder) throw new Error("Pasta nao encontrada");
  const slot = targetSlot || recordAccountSlot(folder);
  const key = `${folder.id}:${slot}`;
  if (folderCreationLocks.has(key)) return folderCreationLocks.get(key);
  const task = ensureLinkedFolderOnDrive(folder, slot).finally(() =>
    folderCreationLocks.delete(key),
  );
  folderCreationLocks.set(key, task);
  return task;
}

async function ensureLinkedFolderOnDrive(folder, targetSlot) {
  const normalized = normalizeFolder(folder);
  if (
    folderAccounts(folder).includes(targetSlot) &&
    targetSlot !== recordAccountSlot(folder)
  ) {
    if (!driveManager?.isConnected(targetSlot))
      throw new Error(
        `Reconecte ${accountLabel(targetSlot)} para enviar arquivos.`,
      );
    if (normalized.driveFolderIds[targetSlot])
      return normalized.driveFolderIds[targetSlot];
    const parent = folder.parentId ? getFolder(folder.parentId) : null;
    const parentDriveId =
      parent && folderAccounts(parent).includes(targetSlot)
        ? await ensureFolderOnDrive(parent, targetSlot)
        : await driveManager.ensureRootFolder(targetSlot);
    const created = await driveManager.createFolder(
      targetSlot,
      folder.name || "Pasta",
      parentDriveId,
    );
    // Re-read the map after the network call: concurrent uploads may add another account.
    const driveFolderIds = {
      ...normalizeFolder(getFolder(folder.id) || folder).driveFolderIds,
      [targetSlot]: created.id,
    };
    await updateDoc(doc(db, "vault_folders", folder.id), { driveFolderIds });
    return created.id;
  }
  let accountSlot = recordAccountSlot(folder);
  if (accountSlot === "legacy") accountSlot = targetSlot;
  if (!isDriveAccountSlot(accountSlot))
    throw new Error("Escolha a conta do Drive para esta pasta");
  if (targetSlot && accountSlot !== targetSlot)
    throw new Error(`A pasta pertence a ${accountSlot.toUpperCase()}`);
  if (!driveManager?.isConnected(accountSlot))
    throw new Error(`Conecte ${accountSlot.toUpperCase()} ao Drive`);
  if (folder.driveFolderId) return folder.driveFolderId;
  const parent = folder.parentId ? getFolder(folder.parentId) : null;
  const parentDriveId = parent
    ? await ensureFolderOnDrive(parent, accountSlot)
    : await driveManager.ensureRootFolder(accountSlot);
  const created = await driveManager.createFolder(
    accountSlot,
    folder.name || "Pasta",
    parentDriveId,
  );
  folder.accountSlot = accountSlot;
  folder.driveFolderId = created.id;
  await updateDoc(doc(db, "vault_folders", folder.id), {
    accountSlot,
    driveFolderId: created.id,
  });
  return created.id;
}

// ??? Delete file ??????????????????????????????????????????
async function deleteFile(file) {
  const confirmed = await openConfirmDialog({
    title: "Mover para lixeira",
    message: `Mover "${file.name}" para a lixeira?`,
    confirmText: "Mover",
    danger: true,
  });
  if (!confirmed) return;
  try {
    await updateDoc(doc(db, "vault_files", file.id), {
      deletedAt: serverTimestamp(),
    });
    addHistory(`Lixeira: ${file.name}`);
    showToast("Arquivo enviado para a lixeira", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

let trashOperationInProgress = false;

async function applyTrashBatch(restore) {
  if (trashOperationInProgress) return;
  const trashed = files.filter(
    (file) => file.deletedAt && matchesAccountView(file),
  );
  if (!trashed.length) {
    showToast(restore ? "Nada para restaurar" : "Lixeira vazia");
    return;
  }
  const action = restore ? "Restaurar" : "Esvaziar";
  trashOperationInProgress = true;
  try {
    const confirmed = await openConfirmDialog({
      title: `${action} lixeira`,
      message: restore
        ? `Restaurar ${trashed.length} arquivo(s) da lixeira?`
        : `Excluir definitivamente ${trashed.length} registro(s) da lixeira?`,
      confirmText: action,
      danger: !restore,
    });
    if (!confirmed) return;

    const deletedRemotely = new Set();
    let remaining = trashed.map((file) => file.id);
    let completed = 0;
    let skipped = 0;
    do {
      const failures = [];
      for (const id of remaining) {
        const file = fileById.get(id);
        if (!file?.deletedAt) {
          skipped++;
          continue;
        }
        try {
          const ref = doc(db, "vault_files", id);
          if (restore) {
            await updateDoc(ref, { deletedAt: null });
          } else {
            if (!deletedRemotely.has(id)) {
              await deleteStoredFilePermanently(file);
              deletedRemotely.add(id);
            }
            await deleteDoc(ref);
            localTextSearch
              .remove(id)
              .catch((error) =>
                console.warn("Limpeza do índice local pendente", error),
              );
          }
          completed++;
        } catch (error) {
          failures.push({ id, message: error.message });
        }
      }
      remaining = failures.map(({ id }) => id);
      const summary =
        `${completed} ${restore ? "restaurado(s)" : "excluído(s)"}` +
        (skipped ? ` · ${skipped} já fora da lixeira` : "") +
        (remaining.length ? ` · ${remaining.length} com erro` : "");
      showToast(summary, remaining.length ? "error" : "success");
      if (
        !remaining.length ||
        !(await openConfirmDialog({
          title: "Operação parcial na lixeira",
          message: `${summary}. ${failures[0].message}`,
          confirmText: "Tentar novamente",
          danger: !restore,
        }))
      )
        break;
    } while (remaining.length);
    if (completed)
      addHistory(
        restore
          ? `Itens restaurados: ${completed}`
          : `Itens excluídos: ${completed}`,
      );
  } finally {
    trashOperationInProgress = false;
  }
}
async function restoreFile(file) {
  try {
    await updateDoc(doc(db, "vault_files", file.id), { deletedAt: null });
    addHistory(`Restaurado: ${file.name}`);
    showToast("Arquivo restaurado", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

async function permanentlyDeleteFile(file) {
  const confirmed = await openConfirmDialog({
    title: "Excluir definitivamente",
    message: `Excluir definitivamente "${file.name}" do app e do provedor de armazenamento?`,
    confirmText: "Excluir",
    danger: true,
  });
  if (!confirmed) return;
  try {
    await deleteStoredFilePermanently(file);
    await deleteDoc(doc(db, "vault_files", file.id));
    await localTextSearch.remove(file.id);
    addHistory(`Removido: ${file.name}`);
    showToast("Registro removido definitivamente", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

async function deleteStoredFilePermanently(file) {
  if (!isGoogleDriveRecord(file)) return;
  const slot = recordAccountSlot(file);
  if (!driveManager?.isConnected(slot))
    throw new Error(
      `Conecte ${slot.toUpperCase()} para excluir o arquivo do Drive`,
    );
  await driveManager.deleteFile(slot, file.driveFileId);
  shelfCoverPreviews.forgetFiles(new Set([file.id]));
  const objectUrl = driveObjectUrls.get(file.id);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  driveObjectUrls.delete(file.id);
  driveThumbnailCache.delete(file.id);
  driveThumbnailSavedAt.delete(file.id);
  persistDriveThumbnailCache();
}

async function renameFile(file) {
  const name = await openTextDialog({
    title: "Renomear arquivo",
    label: "Nome do arquivo",
    value: file.name || "",
    required: true,
  });
  if (name === null) return false;
  const clean = name.trim();
  if (!clean) {
    showToast("Nome vazio", "error");
    return false;
  }
  try {
    if (isGoogleDriveRecord(file)) {
      const slot = recordAccountSlot(file);
      if (!driveManager?.isConnected(slot))
        throw new Error(`Conecte ${slot.toUpperCase()} para renomear no Drive`);
      await driveManager.updateName(slot, file.driveFileId, clean);
    }
    await updateDoc(doc(db, "vault_files", file.id), { name: clean });
    addHistory(`Renomeado: ${file.name} -> ${clean}`);
    file.name = clean;
    showToast("Arquivo renomeado", "success");
    return true;
  } catch (e) {
    showToast("Erro: " + e.message, "error");
    return false;
  }
}

function openTagPicker({ title = "Etiquetas", context = "", selected = [] }) {
  return new Promise((resolve) => {
    if (tagEditorResolve) tagEditorResolve(null);
    tagEditorResolve = resolve;
    tagEditorSelected = normalizeTagEntries(selected);
    tagEditorColor = DEFAULT_TAG_COLOR;
    tagModalTitle.textContent = title;
    tagModalContext.textContent = context;
    tagNameInput.value = "";
    setTagEditorError("");
    renderTagEditor();
    tagModal.classList.add("active");
    setTimeout(() => tagNameInput.focus(), 0);
  });
}

function closeTagPicker(value = null) {
  tagModal.classList.remove("active");
  const resolve = tagEditorResolve;
  tagEditorResolve = null;
  tagEditorSelected = [];
  if (resolve) resolve(value);
}

function setTagEditorError(message) {
  tagEditorError.textContent = message || "";
  tagEditorError.style.display = message ? "block" : "none";
}

function renderTagEditor() {
  const catalog = getTagCatalog();
  const query = tagKey(tagNameInput.value);
  const selectedKeys = new Set(tagEditorSelected.map((tag) => tag.key));
  const matching = query
    ? catalog.filter((tag) => tagKey(tag.name).includes(query))
    : catalog;

  tagSelectedCount.textContent = `${tagEditorSelected.length} de 12`;
  tagSelectedList.innerHTML = tagEditorSelected.length
    ? tagEditorSelected
        .map(
          (
            tag,
          ) => `<button class="tag-selected-item" type="button" data-remove-tag="${esc(tag.key)}" style="${tagInlineStyle(tag)}" title="Remover ${esc(tag.name)}">
            <span>${esc(tag.name)}</span><span aria-hidden="true">×</span>
          </button>`,
        )
        .join("")
    : `<span class="tag-empty-inline">Nenhuma etiqueta selecionada.</span>`;
  tagSelectedList.querySelectorAll("[data-remove-tag]").forEach((button) => {
    button.onclick = () => {
      tagEditorSelected = tagEditorSelected.filter(
        (tag) => tag.key !== button.dataset.removeTag,
      );
      setTagEditorError("");
      renderTagEditor();
    };
  });

  tagExistingCount.textContent = catalog.length
    ? `${catalog.length} no acervo`
    : "";
  tagExistingList.innerHTML = matching.length
    ? matching
        .map(
          (
            tag,
          ) => `<button class="tag-existing-item${selectedKeys.has(tag.key) ? " active" : ""}" type="button" data-existing-tag="${esc(tag.key)}" aria-pressed="${selectedKeys.has(tag.key)}">
            <span class="tag-color-label" style="${tagInlineStyle(tag)}">${esc(tag.name)}</span>
            <span class="tag-existing-usage">${tagUsageText(tag)}</span>
            <span class="tag-existing-check" aria-hidden="true">${selectedKeys.has(tag.key) ? "✓" : ""}</span>
          </button>`,
        )
        .join("")
    : `<p class="tag-empty-message">${query ? "Nenhuma etiqueta existente corresponde à busca." : "Ainda não há etiquetas no acervo."}</p>`;
  tagExistingList.querySelectorAll("[data-existing-tag]").forEach((button) => {
    button.onclick = () => toggleTagEditorSelection(button.dataset.existingTag);
  });

  const cleanName = cleanTagName(tagNameInput.value);
  const exact = catalog.find((tag) => tag.key === tagKey(cleanName));
  const alreadySelected = exact && selectedKeys.has(exact.key);
  $("createTagBtn").disabled = !cleanName || alreadySelected;
  $("createTagBtn").textContent = alreadySelected
    ? "Já selecionada"
    : exact
      ? "Adicionar etiqueta"
      : "Criar etiqueta";
  tagColorOptions.hidden = !!exact;
  syncTagColorControls(cleanName);
}

function syncTagColorControls(name = cleanTagName(tagNameInput.value)) {
  const color = isTagColor(tagEditorColor)
    ? tagEditorColor.toLowerCase()
    : DEFAULT_TAG_COLOR;
  tagEditorColor = color;
  tagColorPicker.value = color;
  tagHexInput.value = color.toUpperCase();
  tagHexInput.setCustomValidity("");
  tagHexInput.removeAttribute("aria-invalid");
  tagColorPreview.textContent = name || "Nova etiqueta";
  tagColorPreview.setAttribute("style", tagInlineStyle({ name, color }));
}

function toggleTagEditorSelection(key) {
  const cleanKey = tagKey(key);
  const selected = tagEditorSelected.some((tag) => tag.key === cleanKey);
  if (selected) {
    tagEditorSelected = tagEditorSelected.filter((tag) => tag.key !== cleanKey);
  } else {
    if (tagEditorSelected.length >= 12) {
      setTagEditorError("Cada item pode ter no máximo 12 etiquetas.");
      return;
    }
    const tag = getTagCatalog().find((item) => item.key === cleanKey);
    if (tag) tagEditorSelected = mergeTagEntries(tagEditorSelected, [tag]);
  }
  setTagEditorError("");
  renderTagEditor();
}

function addTagFromInput() {
  const name = cleanTagName(tagNameInput.value);
  if (!name) {
    setTagEditorError("Digite um nome para a etiqueta.");
    return;
  }
  if (tagEditorSelected.length >= 12) {
    setTagEditorError("Cada item pode ter no máximo 12 etiquetas.");
    return;
  }
  const existing = getTagCatalog().find((tag) => tag.key === tagKey(name));
  tagEditorSelected = mergeTagEntries(tagEditorSelected, [
    existing || { name, color: tagEditorColor },
  ]);
  tagNameInput.value = "";
  setTagEditorError("");
  renderTagEditor();
  tagNameInput.focus();
}

async function editRecordTags(record, collectionName, kindLabel) {
  const tags = await openTagPicker({
    title: `Etiquetas ${kindLabel}`,
    context: record.name || "Item",
    selected: record.tags,
  });
  if (tags === null) return false;
  try {
    const normalizedTags = normalizeTagEntries(tags);
    await updateDoc(doc(db, collectionName, record.id), {
      tags: normalizedTags,
    });
    record.tags = normalizedTags;
    addHistory(`Etiquetas ${kindLabel}: ${record.name}`);
    showToast("Etiquetas atualizadas", "success");
    return true;
  } catch (e) {
    showToast("Erro: " + e.message, "error");
    return false;
  }
}

function editTags(file) {
  return editRecordTags(file, "vault_files", "do arquivo");
}

function editFolderTags(folder) {
  return editRecordTags(folder, "vault_folders", "da pasta");
}

function openTagManager() {
  tagManagerSelectedKey = "";
  tagManagerSearch.value = "";
  tagManagerSort.value = "usage";
  tagManagerStatus.textContent = "";
  setTagManagerError("");
  clearTagManagerEditor();
  renderTagManagerList();
  setPanelOpen(toolsPanel, $("toolsPanelToggle"), false);
  tagManagerModal.classList.add("active");
  setTimeout(() => tagManagerSearch.focus(), 0);
}

function closeTagManager() {
  if (tagManagerBusy) return;
  tagManagerModal.classList.remove("active");
  tagManagerSelectedKey = "";
}

function setTagManagerError(message) {
  tagManagerError.textContent = message || "";
}

function getManagedTagCatalog() {
  return getTagCatalog({ includeTrash: true });
}

function renderTagManagerList() {
  const catalog = getManagedTagCatalog();
  const taggedFiles = files.filter(
    (file) => normalizeTagEntries(file.tags).length > 0,
  ).length;
  const taggedFolders = folders.filter(
    (folder) => normalizeTagEntries(folder.tags).length > 0,
  ).length;
  const query = tagKey(tagManagerSearch.value);
  const visible = catalog
    .filter((tag) => !query || tag.key.includes(query))
    .sort((a, b) =>
      tagManagerSort.value === "name"
        ? a.name.localeCompare(b.name, "pt-BR")
        : b.count - a.count || a.name.localeCompare(b.name, "pt-BR"),
    );

  tagManagerStats.textContent = `${catalog.length} etiqueta${catalog.length === 1 ? "" : "s"} · ${taggedFiles} arquivo${taggedFiles === 1 ? "" : "s"} · ${taggedFolders} pasta${taggedFolders === 1 ? "" : "s"}`;
  tagManagerList.innerHTML = visible.length
    ? visible
        .map(
          (
            tag,
          ) => `<button class="tag-manager-item${tag.key === tagManagerSelectedKey ? " active" : ""}" type="button" data-manage-tag="${esc(tag.key)}" aria-pressed="${tag.key === tagManagerSelectedKey}" style="${tagInlineStyle(tag)}">
            <span class="tag-manager-color" aria-hidden="true"></span>
            <span class="tag-manager-item-copy"><strong>${esc(tag.name)}</strong><small>${esc(tag.color.toUpperCase())}</small></span>
            <span class="tag-manager-usage">${tagUsageText(tag)}</span>
          </button>`,
        )
        .join("")
    : `<div class="tag-manager-empty"><strong>${catalog.length ? "Nenhuma etiqueta encontrada" : "Ainda não há etiquetas"}</strong><span>${catalog.length ? "Tente outro termo de busca." : "Crie uma etiqueta ao editar um arquivo ou pasta."}</span></div>`;
  tagManagerList.querySelectorAll("[data-manage-tag]").forEach((button) => {
    button.onclick = () => selectManagedTag(button.dataset.manageTag);
  });
}

function clearTagManagerEditor() {
  tagManagerEditor.hidden = true;
  tagManagerPlaceholder.hidden = false;
}

function selectManagedTag(key) {
  const tag = getManagedTagCatalog().find((item) => item.key === tagKey(key));
  if (!tag) {
    tagManagerSelectedKey = "";
    clearTagManagerEditor();
    renderTagManagerList();
    return;
  }
  tagManagerSelectedKey = tag.key;
  tagManagerDraftColor = tag.color;
  tagManagerEditor.hidden = false;
  tagManagerPlaceholder.hidden = true;
  tagManagerEditingName.textContent = tag.name;
  tagManagerEditingUsage.textContent = tagUsageText(tag);
  tagManagerNameInput.value = tag.name;
  tagManagerColorPicker.value = tag.color;
  tagManagerHexInput.value = tag.color.toUpperCase();
  tagManagerHexInput.setCustomValidity("");
  tagManagerHexInput.removeAttribute("aria-invalid");
  setTagManagerError("");

  const alternatives = getManagedTagCatalog().filter(
    (item) => item.key !== tag.key,
  );
  tagManagerMergeTarget.innerHTML = alternatives.length
    ? alternatives
        .map(
          (item) =>
            `<option value="${esc(item.key)}">${esc(item.name)} · ${item.count}</option>`,
        )
        .join("")
    : `<option value="">Nenhuma outra etiqueta</option>`;
  $("mergeManagedTag").disabled = alternatives.length === 0;
  syncManagedTagPreview();
  renderTagManagerList();
}

function syncManagedTagPreview() {
  const name = cleanTagName(tagManagerNameInput.value);
  const color = isTagColor(tagManagerDraftColor)
    ? tagManagerDraftColor
    : DEFAULT_TAG_COLOR;
  tagManagerColorPreview.textContent = name || "Etiqueta";
  tagManagerColorPreview.setAttribute("style", tagInlineStyle({ name, color }));
  $("saveManagedTag").disabled = !name || !isTagColor(color) || tagManagerBusy;
}

function setTagManagerBusy(busy, message = "") {
  tagManagerBusy = busy;
  tagManagerStatus.textContent = message;
  tagManagerModal
    .querySelectorAll("button, input, select")
    .forEach((control) => (control.disabled = busy));
  if (!busy) syncManagedTagPreview();
}

async function rewriteTagAcrossRecords(sourceKey, transform) {
  const affected = [
    ...files.map((record) => ({ record, collectionName: "vault_files" })),
    ...folders.map((record) => ({ record, collectionName: "vault_folders" })),
  ].filter(({ record }) =>
    normalizeTagEntries(record.tags).some((tag) => tag.key === sourceKey),
  );
  let updated = 0;
  let failed = 0;
  for (const { record, collectionName } of affected) {
    const current = normalizeTagEntries(record.tags);
    const next = normalizeTagEntries(transform(current));
    try {
      await updateDoc(doc(db, collectionName, record.id), { tags: next });
      updated += 1;
    } catch (error) {
      console.warn("Nao foi possivel atualizar a etiqueta", record.name, error);
      failed += 1;
    }
  }
  return { updated, failed, total: affected.length };
}

function finishTagManagerOperation(result, message) {
  renderTagSearchOptions();
  renderFolderList();
  renderGrid();
  const feedback = result.failed
    ? `${result.updated} atualizado(s) · ${result.failed} com erro`
    : message;
  tagManagerStatus.textContent = feedback;
  showToast(feedback, result.failed ? "error" : "success");
}

async function saveManagedTag() {
  const source = getManagedTagCatalog().find(
    (tag) => tag.key === tagManagerSelectedKey,
  );
  if (!source) return;
  const name = cleanTagName(tagManagerNameInput.value);
  const color = tagManagerDraftColor.toLowerCase();
  if (!name || !isTagColor(color)) {
    setTagManagerError("Informe um nome e uma cor hexadecimal válida.");
    return;
  }
  const nextKey = tagKey(name);
  const conflict = getManagedTagCatalog().find(
    (tag) => tag.key === nextKey && tag.key !== source.key,
  );
  if (conflict) {
    setTagManagerError(
      `A etiqueta “${conflict.name}” já existe. Use Mesclar para combiná-las.`,
    );
    return;
  }
  if (name === source.name && color === source.color) {
    tagManagerStatus.textContent = "Nenhuma alteração para salvar.";
    return;
  }

  setTagManagerError("");
  setTagManagerBusy(true, `Atualizando ${tagUsageText(source)}...`);
  const replacement = { name, color };
  const result = await rewriteTagAcrossRecords(source.key, (tags) =>
    tags.map((tag) => (tag.key === source.key ? replacement : tag)),
  );
  if (activeSearchTags.delete(source.key)) activeSearchTags.add(nextKey);
  tagManagerSelectedKey = nextKey;
  addHistory(`Etiqueta atualizada: ${source.name} -> ${name}`);
  setTagManagerBusy(false);
  finishTagManagerOperation(result, "Etiqueta atualizada em todo o acervo");
  const selectedExists = getManagedTagCatalog().some(
    (tag) => tag.key === nextKey,
  );
  if (selectedExists) selectManagedTag(nextKey);
  else clearTagManagerEditor();
}

async function mergeManagedTag() {
  const catalog = getManagedTagCatalog();
  const source = catalog.find((tag) => tag.key === tagManagerSelectedKey);
  const target = catalog.find((tag) => tag.key === tagManagerMergeTarget.value);
  if (!source || !target || source.key === target.key) return;
  const confirmed = await openConfirmDialog({
    title: "Mesclar etiquetas",
    message: `Substituir “${source.name}” por “${target.name}” em ${tagUsageText(source)}? A etiqueta “${source.name}” deixará de existir.`,
    confirmText: "Mesclar",
  });
  if (!confirmed) return;

  setTagManagerBusy(true, `Mesclando em ${tagUsageText(source)}...`);
  const result = await rewriteTagAcrossRecords(source.key, (tags) =>
    mergeTagEntries(tags.map((tag) => (tag.key === source.key ? target : tag))),
  );
  if (activeSearchTags.delete(source.key)) activeSearchTags.add(target.key);
  tagManagerSelectedKey = target.key;
  addHistory(`Etiquetas mescladas: ${source.name} -> ${target.name}`);
  setTagManagerBusy(false);
  finishTagManagerOperation(
    result,
    `“${source.name}” foi mesclada em “${target.name}”`,
  );
  selectManagedTag(target.key);
}

async function deleteManagedTag() {
  const source = getManagedTagCatalog().find(
    (tag) => tag.key === tagManagerSelectedKey,
  );
  if (!source) return;
  const confirmed = await openConfirmDialog({
    title: "Excluir etiqueta",
    message: `Remover “${source.name}” de ${tagUsageText(source)}? Arquivos e pastas não serão excluídos.`,
    confirmText: "Excluir etiqueta",
    danger: true,
  });
  if (!confirmed) return;

  setTagManagerBusy(true, `Removendo de ${tagUsageText(source)}...`);
  const result = await rewriteTagAcrossRecords(source.key, (tags) =>
    tags.filter((tag) => tag.key !== source.key),
  );
  activeSearchTags.delete(source.key);
  tagManagerSelectedKey = "";
  addHistory(`Etiqueta excluida: ${source.name}`);
  setTagManagerBusy(false);
  finishTagManagerOperation(result, `Etiqueta “${source.name}” removida`);
  clearTagManagerEditor();
  renderTagManagerList();
}

function openDescriptionModal(file) {
  fileToDescribe = file;
  descriptionFileName.textContent = file.name || "Arquivo";
  descriptionInput.value = file.description || "";
  descriptionModal.classList.add("active");
  setTimeout(() => descriptionInput.focus(), 0);
}

function closeDescriptionModal() {
  descriptionModal.classList.remove("active");
  fileToDescribe = null;
}

async function saveFileDescription() {
  if (!fileToDescribe) return;
  const describedFile = fileToDescribe;
  const description = descriptionInput.value.trim();
  try {
    await updateDoc(doc(db, "vault_files", describedFile.id), { description });
    describedFile.description = description;
    addHistory(`Descricao: ${describedFile.name || "arquivo"}`);
    showToast("Descricao salva", "success");
    closeDescriptionModal();
    const activeFile = lightboxFiles[lightboxIndex];
    if (
      lightbox.classList.contains("active") &&
      activeFile?.id === describedFile.id
    )
      openLightbox(fileById.get(describedFile.id) || describedFile);
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

async function editFileInfo(file) {
  const values = await openFieldsDialog({
    title: "Informacoes do arquivo",
    confirmText: "Salvar",
    fields: [
      {
        name: "description",
        label: "Descricao",
        type: "textarea",
        value: file.description || "",
        rows: 4,
      },
      {
        name: "priority",
        label: "Prioridade",
        type: "select",
        value: file.priority || "normal",
        options: [
          { value: "normal", label: "Normal" },
          { value: "important", label: "Importante" },
          { value: "critical", label: "Critica" },
        ],
      },
      {
        name: "eventDate",
        label: "Data do arquivo/evento",
        type: "date",
        value: file.eventDate || "",
      },
      {
        name: "dueDate",
        label: "Data limite",
        type: "date",
        value: file.dueDate || "",
      },
      {
        name: "fields",
        label: "Campos personalizados",
        value: customFieldsToText(file.customFields),
        placeholder: "chave: valor, outra: valor",
      },
      {
        name: "note",
        label: "Adicionar anotacao",
        type: "textarea",
        value: "",
        rows: 3,
      },
    ],
  });
  if (!values) return;
  const { description, priority, eventDate, dueDate, fields, note } = values;
  const cleanPriority = ["normal", "important", "critical"].includes(
    priority.trim(),
  )
    ? priority.trim()
    : "normal";
  const notes = normalizeNotes(file.notes);
  if (note.trim())
    notes.unshift({ text: note.trim(), at: new Date().toLocaleString() });
  try {
    await updateDoc(doc(db, "vault_files", file.id), {
      description: description.trim(),
      priority: cleanPriority,
      eventDate: eventDate.trim(),
      dueDate: dueDate.trim(),
      customFields: parseCustomFields(fields),
      notes: notes.slice(0, 20),
    });
    addHistory(`Info atualizada: ${file.name || "arquivo"}`);
    showToast("Informacoes atualizadas", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

async function shareFile(file) {
  const url = isGoogleDriveRecord(file) ? driveViewUrl(file) : file.url;
  if (!url) {
    showToast("Arquivo sem link", "error");
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast("Link copiado", "success");
  } catch {
    await openTextDialog({
      title: "Copiar link",
      label: "Link do arquivo",
      value: url,
    });
  }
}

// ??? Delete folder ????????????????????????????????????????
let folderDeletionInProgress = false;

async function deleteFolder(folderId, name) {
  if (folderDeletionInProgress) return;
  const folder = getFolder(folderId);
  if (!folder) return;
  const descendantFolderIds = getDescendantFolderIds(
    folderId,
    (id) => folderChildrenByParent.get(id) || [],
  );
  const affectedFolderIds = new Set([folderId, ...descendantFolderIds]);
  const affectedFiles = files.filter((file) =>
    affectedFolderIds.has(file.folderId),
  );
  const count = affectedFiles.length;
  const subCount = descendantFolderIds.length;
  let msg = `Excluir a pasta "${name}"?`;
  if (count > 0) msg += `\n${count} arquivo(s) voltarao para a pasta pai.`;
  if (subCount > 0) msg += `\n${subCount} subpasta(s) tambem serao excluidas.`;
  msg += "\nAs pastas vazias no Drive serão enviadas à lixeira.";
  const parentId = folder.parentId || null;
  folderDeletionInProgress = true;
  try {
    const confirmed = await openConfirmDialog({
      title: "Excluir pasta",
      message: msg,
      confirmText: "Excluir",
      danger: true,
    });
    if (!confirmed) return;

    await queueLibraryMutation(async () => {
      const liveRows = (await allRecords(db)).filter((row) => !row.removed && !row.data?.privateVault);
      const currentFolders = new Map();
      const children = new Map();
      for (const row of liveRows) {
        if (row.collection !== "vault_folders") continue;
        const current = { ...row.data, id: row.id };
        currentFolders.set(row.id, current);
        const parent = normalizeFolderId(current.parentId);
        const siblings = children.get(parent) || [];
        siblings.push(current);
        children.set(parent, siblings);
      }
      const latest = currentFolders.get(folderId);
      const currentIds = getDescendantFolderIds(folderId, (id) => children.get(id) || []);
      const expectedParents = new Map(affectedFiles.map((file) => [file.id, file.folderId]));
      const currentFiles = liveRows.filter((row) => row.collection === "vault_files" &&
        affectedFolderIds.has(row.data.folderId),
      ).map((row) => ({ ...row.data, id: row.id }));
      if (!latest || latest.name !== folder.name || (latest.parentId || null) !== parentId ||
        currentIds.length !== descendantFolderIds.length ||
        currentIds.some((id) => !affectedFolderIds.has(id)) ||
        currentFiles.length !== expectedParents.size ||
        currentFiles.some((file) => expectedParents.get(file.id) !== file.folderId))
        throw new Error("O conteúdo da pasta mudou. Tente novamente.");

      const remoteFolders = new Map();
      for (const id of [...affectedFolderIds].reverse()) {
        const linkedIds = normalizeFolder(currentFolders.get(id)).driveFolderIds;
        for (const [slot, driveId] of Object.entries(linkedIds)) {
          if (driveId && isDriveAccountSlot(slot))
            remoteFolders.set(`${slot}/${driveId}`, { slot, driveId });
        }
      }
      const knownItems = new Set(remoteFolders.keys());
      for (const file of currentFiles) {
        if (isGoogleDriveRecord(file))
          knownItems.add(`${recordAccountSlot(file)}/${file.driveFileId}`);
      }
      const nonemptyMessage =
        "A pasta tem itens no Drive que não podem ser movidos pelo catálogo. Verifique o cofre e o conteúdo da pasta antes de tentar de novo.";
      for (const { slot, driveId } of remoteFolders.values()) {
        if (!driveManager?.isConnected(slot))
          throw new Error(
            `Reconecte ${slotTag(slot)} para verificar a pasta no Drive.`,
          );
        const children = await driveManager.listFolderChildren(slot, driveId);
        if (children.some(({ id }) => !knownItems.has(`${slot}/${id}`)))
          throw new Error(nonemptyMessage);
      }

      for (const file of currentFiles) {
        if (fileById.get(file.id)?.folderId !== file.folderId)
          throw new Error("O conteúdo da pasta mudou. Tente novamente.");
        await moveStoredFileTo(file, parentId);
        await updateDoc(doc(db, "vault_files", file.id), { folderId: parentId });
      }
      for (const { slot, driveId } of remoteFolders.values()) {
        const children = await driveManager.listFolderChildren(slot, driveId);
        if (children.length) throw new Error(nonemptyMessage);
        await driveManager.trashFile(slot, driveId);
      }
      if (files.some((file) => affectedFolderIds.has(file.folderId)))
        throw new Error("O conteúdo da pasta mudou. Tente novamente.");
      await updateCatalogBatch(
        db,
        [...affectedFolderIds].map((id) => ({
          collection: "vault_folders",
          id,
          removed: true,
        })),
      );
    });
  } catch (error) {
    showToast(error.message, "error");
    return;
  } finally {
    folderDeletionInProgress = false;
  }
  showToast("Pasta excluida", "success");
  addHistory(`Pasta excluida: ${name}`);
}

function getDescendantFolderIds(folderId, childrenOf = getFolderChildren) {
  const descendants = [];
  const queue = [...childrenOf(folderId)];
  const seen = new Set([folderId]);
  for (let index = 0; index < queue.length; index += 1) {
    const child = queue[index];
    if (!child || seen.has(child.id)) continue;
    seen.add(child.id);
    descendants.push(child.id);
    queue.push(...childrenOf(child.id));
  }
  return descendants;
}

// ??? Lightbox ?????????????????????????????????????????????
function lightboxFileTypeLabel(file) {
  return (
    { image: "Foto", video: "Vídeo", document: "Documento" }[file?.fileType] ||
    "Arquivo"
  );
}

function setLightboxInfoVisible(visible, persist = true) {
  lightboxInfoVisible = !!visible;
  lightbox.classList.toggle("info-hidden", !lightboxInfoVisible);
  lightboxInfoToggle.setAttribute("aria-expanded", String(lightboxInfoVisible));
  lightboxInfoToggle.title = lightboxInfoVisible
    ? "Ocultar detalhes"
    : "Mostrar detalhes";
  lightboxInfoToggle.setAttribute(
    "aria-label",
    lightboxInfoVisible ? "Ocultar detalhes" : "Mostrar detalhes",
  );
  if (persist)
    localStorage.setItem(
      "vault_viewer_details",
      lightboxInfoVisible ? "visible" : "hidden",
    );
}

function renderLightboxFilmstrip(file) {
  if (!lightboxFiles.length) {
    lightboxFilmstrip.innerHTML = "";
    return;
  }
  const visibleItems = 13;
  const half = Math.floor(visibleItems / 2);
  const start = Math.max(
    0,
    Math.min(
      Math.max(0, lightboxFiles.length - visibleItems),
      lightboxIndex - half,
    ),
  );
  const windowFiles = lightboxFiles.slice(start, start + visibleItems);
  lightboxFilmstrip.classList.toggle("single-item", lightboxFiles.length === 1);
  lightboxFilmstrip.innerHTML = windowFiles
    .map((item, offset) => {
      const thumb = mediaThumbUrl(item, 180, 120);
      const isMedia = item.fileType === "image" || item.fileType === "video";
      const placeholderIcon =
        item.fileType === "video" ? icon("Film") : icon("Image");
      const preview = isMedia
        ? thumb
          ? `<img src="${esc(thumb)}" ${isGoogleDriveRecord(item) ? `data-drive-file-id="${esc(item.id)}"` : ""} alt="" loading="lazy" />`
          : `<span class="lightbox-filmstrip-icon" ${isGoogleDriveRecord(item) ? `data-drive-thumb-id="${esc(item.id)}"` : ""}>${placeholderIcon}</span>`
        : `<span class="lightbox-filmstrip-icon lightbox-filmstrip-doc">${docIcon(item.name)}</span>`;
      const position = start + offset + 1;
      return `<button class="lightbox-filmstrip-item${item.id === file.id ? " active" : ""}" type="button" data-lightbox-file-id="${esc(item.id)}" aria-label="Abrir ${esc(item.name)} (${position} de ${lightboxFiles.length})" ${item.id === file.id ? 'aria-current="true"' : ""}>
        <span class="lightbox-filmstrip-thumb">${preview}${item.fileType === "video" ? `<span class="lightbox-filmstrip-play">${icon("Play")}</span>` : ""}</span>
        <span class="lightbox-filmstrip-name">${esc(item.name)}</span>
      </button>`;
    })
    .join("");
  lightboxFilmstrip
    .querySelectorAll("[data-lightbox-file-id]")
    .forEach((button) => {
      button.onclick = () => {
        const nextFile =
          lightboxFiles.find(
            (item) => item.id === button.dataset.lightboxFileId,
          ) || fileById.get(button.dataset.lightboxFileId);
        if (nextFile) openLightbox(nextFile);
      };
    });
  hydrateDriveThumbnails(lightboxFilmstrip);
}

function scheduleLightboxPrefetch() {
  clearTimeout(lightboxPrefetchTimer);
  const generation = lightboxGeneration;
  lightboxPrefetchTimer = setTimeout(() => {
    if (
      generation !== lightboxGeneration ||
      !lightbox.classList.contains("active")
    )
      return;
    const candidates = [
      lightboxFiles[lightboxIndex + 1],
      lightboxFiles[lightboxIndex - 1],
    ].filter(Boolean);
    candidates.forEach((candidate, index) => {
      if (!["image", "video"].includes(candidate.fileType)) return;
      if (isGoogleDriveRecord(candidate)) {
        loadDriveThumbnail(candidate).catch(() => {});
        return;
      }
      const url =
        candidate.fileType === "image" && index === 0
          ? cloudPreview(candidate.cloudPublicId, "image") || candidate.url
          : mediaThumbUrl(candidate, 900, 650);
      if (!url) return;
      const preload = new Image();
      preload.decoding = "async";
      preload.src = url;
    });
  }, 180);
}

function openLightbox(file, artworkOpener = artworkLightboxOpener) {
  const sameFile =
    lightbox.classList.contains("active") &&
    currentLightboxFile()?.id === file.id;
  closeLightbox();
  artworkLightboxOpener = artworkOpener;
  const generation = ++lightboxGeneration;
  lightboxIndex = lightboxFiles.findIndex((item) => item.id === file.id);
  if (lightboxIndex < 0) {
    lightboxFiles = [file];
    lightboxIndex = 0;
  }
  if (!sameFile) rememberRecentlyViewed(file);

  lightboxTitle.textContent = file.name || "Arquivo sem nome";
  lightboxType.textContent = lightboxFileTypeLabel(file);
  lightboxPosition.textContent = `${lightboxIndex + 1} de ${lightboxFiles.length}`;
  lightboxInner.innerHTML = "";
  lightboxInner.toggleAttribute("data-initial-focus", file.fileType === "image");
  if (file.fileType === "image") {
    const img = document.createElement("img");
    img.alt = file.name;
    img.loading = "eager";
    img.decoding = "async";
    const reading = openLightboxImage(file, img);
    if (isGoogleDriveRecord(file)) {
      img.onerror = () => {
        if (generation === lightboxGeneration && img.src.startsWith("blob:"))
          showMissingLightbox(
            file,
            "O arquivo foi baixado, mas o navegador não conseguiu abrir este formato de imagem.",
          );
      };
      fetchStoredBlob(file, reading.controller.signal)
        .then((blob) => {
          if (generation !== lightboxGeneration) return;
          reading.url = URL.createObjectURL(blob);
          img.src = reading.url;
        })
        .catch((error) => {
          if (generation === lightboxGeneration)
            showMissingLightbox(file, error.message);
        });
    } else {
      const original = file.cloudPublicId && cloudName
        ? `https://res.cloudinary.com/${cloudName}/image/upload/${file.cloudPublicId}`
        : file.url;
      let fallback = original === file.url ? "" : file.url;
      img.onerror = () => {
        if (generation !== lightboxGeneration) return;
        if (fallback) {
          const url = fallback;
          fallback = "";
          img.src = url;
          return;
        }
        showMissingLightbox(file);
      };
      if (original) img.src = original;
    }
    lightboxInner.appendChild(img);
  } else if (file.fileType === "video") {
    const vid = document.createElement("video");
    vid.crossOrigin = "anonymous";
    vid.controls = true;
    vid.autoplay = true;
    vid.muted = privacy.muted();
    vid.playsInline = true;
    vid.preload = "metadata";
    vid.addEventListener("loadedmetadata", () => {
      if (file.playbackPosition > 0 && file.playbackPosition < vid.duration - 2)
        vid.currentTime = file.playbackPosition;
    });
    let lastSavedAt = 0;
    const persistPosition = () => {
      if (
        generation !== lightboxGeneration ||
        vid.readyState < 1 ||
        !Number.isFinite(vid.currentTime)
      )
        return;
      void updateDoc(doc(db, "vault_files", file.id), {
        playbackPosition: vid.ended ? 0 : vid.currentTime,
      }).catch((error) => showToast(error.message, "error"));
    };
    vid.addEventListener("timeupdate", () => {
      if (Date.now() - lastSavedAt > 10000) {
        lastSavedAt = Date.now();
        persistPosition();
      }
    });
    vid.addEventListener("pause", persistPosition);
    vid.addEventListener("ended", persistPosition);
    vid.poster = mediaThumbUrl(file) || "";
    vid.volume = Number(localStorage.getItem("vault_video_volume") || "0.8");
    vid.playbackRate = Number(localStorage.getItem("vault_video_speed") || "1");
    vid.onvolumechange = () =>
      localStorage.setItem("vault_video_volume", String(vid.volume));
    vid.onratechange = () =>
      localStorage.setItem("vault_video_speed", String(vid.playbackRate));
    vid.onerror = () => {
      if (generation !== lightboxGeneration) return;
      showMissingLightbox(
        file,
        "Não foi possível reproduzir este vídeo. Verifique a conexão ou o formato do arquivo.",
      );
    };
    lightboxInner.appendChild(vid);
    if (isGoogleDriveRecord(file)) {
      const status = document.createElement("span");
      status.className = "lightbox-loading-status";
      status.textContent = "Carregando video original...";
      status.setAttribute("role", "status");
      lightboxInner.append(status);
      fetchStoredBlob(file)
        .then((blob) => {
          if (generation !== lightboxGeneration) return;
          lightboxVideoUrl = URL.createObjectURL(blob);
          vid.src = lightboxVideoUrl;
          status.remove();
        })
        .catch((error) => {
          if (generation === lightboxGeneration)
            showMissingLightbox(file, error.message);
        });
    } else {
      vid.src = file.url;
    }
  } else {
    renderDocumentPreview(file, generation);
  }

  const folderName = getFolderPathLabel(file.folderId) || "Raiz";
  const fileDate = file.eventDate
    ? formatCardDate(file.eventDate)
    : formatDateValue(file.createdAt);
  const dimensions =
    file.width && file.height ? `${file.width} × ${file.height} px` : "";
  const provider = isGoogleDriveRecord(file)
    ? "Google Drive"
    : file.provider || "Armazenamento legado";
  const priority =
    { important: "Importante", critical: "Muito importante" }[file.priority] ||
    "Normal";
  const favLabel = file.favorite ? "Favoritado" : "Favoritar";
  const mediaViewActions = ["image", "video"].includes(file.fileType)
    ? `<button class="lb-action-btn is-active" id="lbFitBtn" type="button" aria-pressed="true" title="Ajustar à tela (A)">${icon("ScanLine")}<span>Ajustar</span></button>
       <button class="lb-action-btn" id="lbOriginalBtn" type="button" aria-pressed="false" title="Tamanho original (O)">${icon("Square")}<span>Original</span></button>`
    : "";
  const imageActions =
    file.fileType === "image"
      ? `<button class="lb-action-btn" id="lbZoomOut" type="button" title="Diminuir zoom (-)">${icon("ZoomOut")}<span>Diminuir</span></button>
         <button class="lb-action-btn" id="lbZoomIn" type="button" title="Aumentar zoom (+)">${icon("ZoomIn")}<span>Aumentar</span></button>
         <button class="lb-action-btn" id="lbMangaBtn" type="button">${icon("BookOpen")}<span>Ler pasta</span></button>`
      : "";
  const videoActions =
    file.fileType === "video"
      ? `<button class="lb-action-btn" id="lbSpeedBtn" type="button">${icon("Play")}<span>Velocidade</span></button>
         <button class="lb-action-btn" id="lbCoverBtn" type="button">${icon("ScanLine")}<span>Usar frame</span></button>
         <button class="lb-action-btn" id="lbChooseCoverBtn" type="button">${icon("Images")}<span>Escolher capa</span></button>`
      : "";

  lightboxInfo.innerHTML = `
    <section class="lb-panel-section lb-summary-section">
      <div class="lb-section-heading">
        <div><span class="lb-eyebrow">Arquivo</span><h2>Detalhes</h2></div>
        <span class="account-badge">${esc(accountBadge(file))}</span>
      </div>
      <dl class="lb-detail-list">
        <div><dt>Tipo</dt><dd>${esc(lightboxFileTypeLabel(file))}</dd></div>
        <div><dt>Tamanho</dt><dd>${esc(fmtSize(file.size))}</dd></div>
        ${dimensions ? `<div><dt>Resolução</dt><dd>${esc(dimensions)}</dd></div>` : ""}
        <div><dt>Data</dt><dd>${esc(fileDate)}</dd></div>
        <div><dt>Pasta</dt><dd title="${esc(folderName)}">${esc(folderName)}</dd></div>
        <div><dt>Origem</dt><dd>${esc(provider)}</dd></div>
        <div><dt>Prioridade</dt><dd>${esc(priority)}</dd></div>
      </dl>
    </section>
    <section class="lb-panel-section">
      <div class="lb-section-heading"><div><span class="lb-eyebrow">Organização</span><h2>Etiquetas</h2></div></div>
      <div class="lb-tag-list">${renderTagPills(file.tags, { emptyText: "Nenhuma etiqueta" })}</div>
    </section>
    <section class="lb-panel-section">
      <div class="lb-section-heading"><div><span class="lb-eyebrow">Contexto</span><h2>Descrição</h2></div></div>
      <p class="lb-description${file.description ? "" : " is-empty"}">${esc(file.description || "Nenhuma descrição adicionada.")}</p>
    </section>
    <section class="lb-panel-section">
      <div class="lb-section-heading"><div><span class="lb-eyebrow">Atalhos</span><h2>Ações</h2></div></div>
      <p class="lb-shortcut-help"><kbd>F</kbd> favorito <kbd>T</kbd> etiquetas <kbd>M</kbd> mover <kbd>0–5</kbd> avaliação <kbd>A</kbd> ajustar <kbd>O</kbd> original <kbd>Enter</kbd> tela cheia</p>
      <div class="lb-actions">
        ${mediaViewActions}
        ${imageActions}
        ${videoActions}
        <button class="lb-action-btn ${file.favorite ? "is-active" : ""}" id="lbFavBtn" type="button">${icon("Star")}<span>${favLabel}</span></button>
        <button class="lb-action-btn" id="lbDescriptionBtn" type="button">${icon("FileText")}<span>Descrição</span></button>
        <button class="lb-action-btn" id="lbTagsBtn" type="button">${icon("Tags")}<span>Etiquetas</span></button>
        <button class="lb-action-btn" id="lbMoveBtn" type="button">${icon("FolderOpen")}<span>Mover</span></button>
        <button class="lb-action-btn" id="lbRenameBtn" type="button">${icon("FileText")}<span>Renomear</span></button>
        <button class="lb-action-btn" id="lbShareBtn" type="button">${icon("Copy")}<span>Copiar link</span></button>
        <button class="lb-action-btn" id="lbFullscreenBtn" type="button" title="Tela cheia (Enter)">${icon("PanelLeftClose")}<span>Tela cheia</span></button>
        <button class="lb-action-btn lb-link lb-download-btn" id="lbDownloadBtn" type="button">${icon("Download")}<span>Baixar arquivo</span></button>
      </div>
      ${file.fileType === "image" ? readingOptions() : ""}
    </section>
    ${file.fileType === "video" ? '<section class="lb-panel-section"><div class="lb-section-heading"><div><span class="lb-eyebrow">Vídeo</span><h2>Cenas salvas</h2></div></div><div class="video-scenes" id="videoScenes" aria-label="Cenas salvas"></div></section>' : ""}`;

  mountRatingControls(file);
  $("lbDownloadBtn").onclick = () => downloadStoredFile(file);
  $("lbFavBtn").onclick = async () => {
    await toggleFavorite(file);
    const updated = fileById.get(file.id) || file;
    if (lightbox.classList.contains("active")) openLightbox(updated);
  };
  $("lbMoveBtn").onclick = () => openMoveModal(file);
  $("lbRenameBtn").onclick = async () => {
    if ((await renameFile(file)) && lightbox.classList.contains("active"))
      openLightbox(fileById.get(file.id) || file);
  };
  $("lbTagsBtn").onclick = async () => {
    if ((await editTags(file)) && lightbox.classList.contains("active"))
      openLightbox(fileById.get(file.id) || file);
  };
  $("lbDescriptionBtn").onclick = () => openDescriptionModal(file);
  $("lbShareBtn").onclick = () => shareFile(file);
  $("lbFullscreenBtn").onclick = toggleLightboxFullscreen;
  if (["image", "video"].includes(file.fileType)) {
    $("lbFitBtn").onclick = () => setLightboxFitMode("fit");
    $("lbOriginalBtn").onclick = () => setLightboxFitMode("original");
  }
  if (file.fileType === "image") {
    $("lbZoomIn").onclick = () => setLightboxZoom(lightboxZoom + 0.25);
    $("lbZoomOut").onclick = () => setLightboxZoom(lightboxZoom - 0.25);
    $("lbMangaBtn").onclick = () => {
      closeLightbox();
      openMangaReader(file);
    };
    lightboxReading.refreshOptions = bindReadingOptions(
      lightboxInfo.querySelector(".image-reading-options"),
      () => lightboxReading || {},
      (preference) => {
        lightboxReading.preference = preference;
        layoutLightboxImage();
      },
      () => ({ fit: "auto" }),
    );
  }
  if (file.fileType === "video") {
    $("lbSpeedBtn").onclick = () => cycleVideoSpeed();
    $("lbCoverBtn").onclick = () => saveCurrentVideoFrame(file);
    $("lbChooseCoverBtn").onclick = () =>
      openVideoCoverPicker(fileById.get(file.id) || file);
    installVideoScenes({
      video: lightboxInner.querySelector("video"),
      container: $("videoScenes"),
      getFile: () => fileById.get(file.id) || file,
      save: async (sceneBookmarks) => {
        await updateDoc(doc(db, "vault_files", file.id), { sceneBookmarks });
        file.sceneBookmarks = sceneBookmarks;
      },
      ask: openTextDialog,
      icon,
      toast: showToast,
    });
  }

  lightboxPrev.onclick = () => navigateLightbox(-1);
  lightboxNext.onclick = () => navigateLightbox(1);
  lightboxPrev.disabled = lightboxIndex <= 0;
  lightboxNext.disabled =
    lightboxIndex < 0 || lightboxIndex >= lightboxFiles.length - 1;
  renderLightboxFilmstrip(file);
  setLightboxInfoVisible(lightboxInfoVisible, false);
  lightbox.classList.add("active");
  lightboxInner.scrollTop = 0;
  lightboxInner.scrollLeft = 0;
  lightboxInfo.scrollTop = 0;
  if (lightboxReading) layoutLightboxImage(imagePosition(file));
  else setLightboxFitMode("fit");
  scheduleLightboxPrefetch();
}

function openLightboxImage(file, image) {
  const dimensions = { width: Number(file.width) || 800, height: Number(file.height) || 1200 };
  const reading = {
    file, image, dimensions, controller: new AbortController(),
    preference: readingPreferences(file, dimensions, { fit: "auto" }),
    loaded: false,
  };
  lightboxReading = reading;
  lightboxZoom = 1;
  lightboxInner.classList.add("reading-image");
  $("lbReadingControls").hidden = false;
  image.onload = () => {
    if (reading !== lightboxReading) return;
    const anchor = reading.loaded ? readingAnchor(lightboxInner, image) : imagePosition(file);
    reading.dimensions = { width: image.naturalWidth, height: image.naturalHeight };
    if (!reading.changed)
      reading.preference = readingPreferences(file, reading.dimensions, { fit: "auto" });
    reading.loaded = true;
    layoutLightboxImage(anchor);
    reading.refreshOptions?.();
  };
  if (globalThis.ResizeObserver) {
    reading.observer = new ResizeObserver(() => {
      if (reading === lightboxReading) layoutLightboxImage();
    });
    reading.observer.observe(lightboxInner);
  }
  return reading;
}

function layoutLightboxImage(anchor = readingAnchor(lightboxInner, lightboxReading?.image)) {
  if (!lightboxReading) return;
  const { image, dimensions, preference } = lightboxReading;
  const width = imageReadingWidth({
    ...dimensions, ...viewportSpace(lightboxInner), limit: preference.width,
    threshold: preference.threshold, fit: preference.fit,
  });
  image.style.width = `${width * lightboxZoom}px`;
  image.style.height = "auto";
  image.style.aspectRatio = `${dimensions.width} / ${dimensions.height}`;
  restoreReadingAnchor(lightboxInner, image, anchor);
  $("lbImageFit").value = preference.fit;
  lightboxFitMode = preference.fit === "screen" ? "fit" : preference.fit;
  lightboxInner.classList.toggle("original-size", preference.fit === "original");
  updateLightboxReadingProgress();
  syncLightboxViewControls();
}

function updateLightboxReadingProgress() {
  const progress = $("lbReadingProgress");
  progress.hidden = !lightboxReading || lightboxInner.scrollHeight <= lightboxInner.clientHeight + 1;
  if (!progress.hidden) progress.value = `${Math.round(scrollProgress(lightboxInner) * 100)}%`;
}

function saveLightboxReadingPosition() {
  if (!lightboxReading?.loaded || lightboxInner.scrollHeight <= lightboxInner.clientHeight + 1) return;
  const { file, image } = lightboxReading;
  rememberImagePosition(file, readingAnchor(lightboxInner, image));
}

$("lbImageFit").onchange = (event) => setLightboxFitMode(event.target.value);
lightboxInner.addEventListener("scroll", updateLightboxReadingProgress, { passive: true });
window.addEventListener("pagehide", saveLightboxReadingPosition);

function syncLightboxViewControls() {
  const fitButton = $("lbFitBtn");
  const originalButton = $("lbOriginalBtn");
  if (fitButton) {
    const active = lightboxFitMode === "fit";
    fitButton.classList.toggle("is-active", active);
    fitButton.setAttribute("aria-pressed", String(active));
  }
  if (originalButton) {
    const active = lightboxFitMode === "original";
    originalButton.classList.toggle("is-active", active);
    originalButton.setAttribute("aria-pressed", String(active));
  }
  const fullscreenButton = $("lbFullscreenBtn");
  if (fullscreenButton) {
    const label = fullscreenButton.querySelector("span:last-child");
    if (label)
      label.textContent = document.fullscreenElement === lightbox
        ? "Sair da tela cheia"
        : "Tela cheia";
  }
}

function setLightboxFitMode(mode) {
  if (lightboxReading) {
    const anchor = readingAnchor(lightboxInner, lightboxReading.image);
    lightboxReading.changed = true;
    lightboxReading.preference.fit = mode === "fit" ? "screen" : mode;
    lightboxZoom = 1;
    layoutLightboxImage(anchor);
    lightboxReading.refreshOptions?.();
    return;
  }
  lightboxFitMode = mode === "original" ? "original" : "fit";
  lightboxInner.classList.toggle(
    "original-size",
    lightboxFitMode === "original",
  );
  setLightboxZoom(1, { keepMode: true });
  lightboxInner.scrollTop = 0;
  lightboxInner.scrollLeft = 0;
  if (lightboxFitMode === "original") {
    requestAnimationFrame(() => {
      lightboxInner.scrollTop = Math.max(
        0,
        (lightboxInner.scrollHeight - lightboxInner.clientHeight) / 2,
      );
      lightboxInner.scrollLeft = Math.max(
        0,
        (lightboxInner.scrollWidth - lightboxInner.clientWidth) / 2,
      );
    });
  }
  syncLightboxViewControls();
}

function setLightboxZoom(value, options = {}) {
  if (lightboxReading) {
    const anchor = readingAnchor(lightboxInner, lightboxReading.image);
    lightboxZoom = Math.max(0.1, Math.min(4, value));
    layoutLightboxImage(anchor);
    return;
  }
  if (!options.keepMode) {
    lightboxFitMode = "custom";
    lightboxInner.classList.remove("original-size");
  }
  lightboxZoom = Math.max(0.5, Math.min(3, value));
  const media = lightboxInner.querySelector("img, video");
  if (media) {
    media.style.transform = `scale(${lightboxZoom})`;
    media.style.transformOrigin = "center center";
  }
  lightboxInner.classList.toggle("zoomed", lightboxZoom > 1);
  syncLightboxViewControls();
}

function toggleLightboxFullscreen() {
  return toggleFullscreen(lightbox);
}

async function toggleFullscreen(element) {
  try {
    if (document.fullscreenElement === element) await document.exitFullscreen();
    else if (element.requestFullscreen && document.fullscreenEnabled !== false)
      await element.requestFullscreen();
    else showToast("Tela cheia não está disponível neste navegador", "error");
  } catch (error) {
    showToast("Não foi possível abrir em tela cheia", "error");
    console.warn("Falha ao alternar tela cheia", error);
  }
}

document.addEventListener("fullscreenchange", syncLightboxViewControls);

async function renderDocumentPreview(file, generation) {
  const ext = (file.name || "").split(".").pop().toLowerCase();
  if (isGoogleDriveRecord(file) && ext !== "txt") {
    lightboxInner.innerHTML = `<iframe class="doc-preview drive-preview-frame" src="${esc(drivePreviewUrl(file, driveManager?.getAccount(recordAccountSlot(file))?.email || ""))}" title="${esc(file.name)}"></iframe>`;
    return;
  }
  if (ext === "pdf") {
    lightboxInner.innerHTML = `<iframe class="doc-preview" src="${esc(file.url)}" title="${esc(file.name)}"></iframe>`;
    return;
  }
  if (ext === "txt") {
    lightboxInner.innerHTML = `<pre class="text-preview">Carregando texto...</pre>`;
    try {
      const text = await (await fetchStoredBlob(file)).text();
      if (generation !== lightboxGeneration) return;
      lightboxInner.querySelector(".text-preview").textContent = text.slice(
        0,
        200000,
      );
    } catch {
      if (generation !== lightboxGeneration) return;
      lightboxInner.querySelector(".text-preview").textContent =
        "Nao foi possivel carregar a previa do texto.";
    }
    return;
  }
  lightboxInner.innerHTML = `
    <div class="doc-fallback">
      <div class="doc-fallback-icon">${docIcon(file.name)}</div>
      <p>${esc(file.name)}</p>
      <button class="lb-action-btn" id="docDownloadBtn" type="button">Baixar</button>
    </div>`;
  $("docDownloadBtn").onclick = () => downloadStoredFile(file);
}

function navigateLightbox(direction) {
  if (lightboxIndex < 0) return;
  const next = lightboxIndex + direction;
  if (next < 0 || next >= lightboxFiles.length) return;
  openLightbox(lightboxFiles[next]);
}

function cycleVideoSpeed() {
  const video = lightboxInner.querySelector("video");
  if (!video) return;
  const speeds = [0.5, 1, 1.25, 1.5, 2];
  const idx = speeds.findIndex((s) => s > video.playbackRate + 0.01);
  video.playbackRate = idx >= 0 ? speeds[idx] : speeds[0];
  localStorage.setItem("vault_video_speed", String(video.playbackRate));
  showToast(`Velocidade ${video.playbackRate}x`, "success");
}

async function saveCurrentVideoFrame(file) {
  const video = lightboxInner.querySelector("video");
  if (!video) return;
  try {
    await updateDoc(doc(db, "vault_files", file.id), {
      coverTime: Math.round(video.currentTime || 0),
      customCover: captureCover(video),
      coverFileId: null,
    });
    addHistory(`Capa do video: ${file.name}`);
    showToast("Frame salvo como capa", "success");
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

function showMissingLightbox(file, detail = "") {
  lightboxInner.innerHTML = `
    <div class="missing-lightbox">
      <div class="missing-lightbox-title">Arquivo indisponivel</div>
      <p>${esc(detail || "Este item ainda existe no índice local, mas nao foi possivel encontra-lo no provedor de armazenamento.")}</p>
      <button id="removeMissingFile" type="button">Remover registro do app</button>
    </div>
  `;
  $("removeMissingFile").onclick = async () => {
    await deleteFile(file);
    closeLightbox();
  };
}

lightboxInfoToggle.onclick = () => setLightboxInfoVisible(!lightboxInfoVisible);
$("lightboxClose").onclick = closeLightbox;
lightbox.onclick = (e) => {
  if (e.target === lightbox) closeLightbox();
};

function currentLightboxFile() {
  return lightboxIndex >= 0 ? lightboxFiles[lightboxIndex] : null;
}

function handleLightboxShortcut(event) {
  if (!lightbox.classList.contains("active")) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.target.closest("button, a") && ["Enter", " "].includes(event.key))
    return false;
  const file = currentLightboxFile();
  const key = event.key.toLowerCase();
  const run = (callback) => {
    event.preventDefault();
    callback();
    return true;
  };
  if (key === "f" && file)
    return run(async () => {
      await toggleFavorite(file);
      if (lightbox.classList.contains("active"))
        openLightbox(fileById.get(file.id) || file);
    });
  if (key === "t" && file)
    return run(async () => {
      if ((await editTags(file)) && lightbox.classList.contains("active"))
        openLightbox(fileById.get(file.id) || file);
    });
  if (key === "m" && file) return run(() => openMoveModal(file));
  if (["+", "="].includes(event.key))
    return run(() => setLightboxZoom(lightboxZoom + 0.25));
  if (event.key === "-") return run(() => setLightboxZoom(lightboxZoom - 0.25));
  if (/^[0-5]$/.test(event.key) && file)
    return run(() => setFileRating(file.id, Number(event.key)));
  if (key === "a") return run(() => setLightboxFitMode("fit"));
  if (key === "o") return run(() => setLightboxFitMode("original"));
  if (lightboxReading && !event.target.closest("#lightboxInfo") &&
      ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(event.key))
    return run(() => scrollReading(lightboxInner, event.key));
  if (event.key === "Enter") return run(toggleLightboxFullscreen);
  if (event.key === " ") return run(() => navigateLightbox(1));
  return false;
}

document.onkeydown = (e) => {
  const primaryModifier = e.ctrlKey || e.metaKey;
  const blockingOverlay = document.querySelector(
    ".modal-overlay.active,.lightbox.active,.manga-reader.active",
  );
  if (primaryModifier && !e.altKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (blockingOverlay || configModal.style.display === "flex") return;
    setPanelOpen(filterPanel, $("filterPanelToggle"), false);
    setPanelOpen(toolsPanel, $("toolsPanelToggle"), false);
    searchTagsPanel.hidden = true;
    searchTagsToggle.setAttribute("aria-expanded", "false");
    searchInput.focus();
    searchInput.select();
    return;
  }
  if (primaryModifier && !e.altKey && e.key.toLowerCase() === "u") {
    e.preventDefault();
    if (!blockingOverlay && configModal.style.display !== "flex")
      requestUpload();
    return;
  }
  if (primaryModifier && (e.shiftKey || e.altKey) && e.code === "KeyN") {
    if (blockingOverlay || configModal.style.display === "flex") return;
    e.preventDefault();
    openFolderCreateDialog(navState.folderId);
    return;
  }
  if (e.defaultPrevented || e.isComposing ||
    e.target.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox]"))
    return;
  if (navState.section === "files" && !blockingOverlay &&
    configModal.style.display !== "flex" && !mainEl.inert &&
    !e.target.closest?.(".topbar-panel:not([hidden])")) {
    const command = libraryTabShortcut(e);
    if (command) {
      e.preventDefault();
      if (e.repeat) return;
      if (command === "back" || command === "forward") travelLibraryTab(command);
      else changeLibraryTab(command, null, { focus: true });
      return;
    }
  }
  if (
    lightbox.classList.contains("active") &&
    !document.querySelector(".modal-overlay.active") &&
    handleLightboxShortcut(e)
  )
    return;
  if (mangaReader.classList.contains("active")) {
    if (
      e.target.closest("#mtConfirm") ||
      (e.key === " " && e.target.closest("button"))
    )
      return;
    if (e.key.toLowerCase() === "f" && !primaryModifier && !e.altKey) {
      e.preventDefault();
      if (!e.repeat) void toggleFullscreen(mangaReader);
      return;
    }
    if (e.key === "Escape") {
      if (mangaTranslator?.closePanel()) return;
      closeMangaReader();
      return;
    }
    if (!primaryModifier && !e.altKey && ["+", "=", "-"].includes(e.key)) {
      e.preventDefault();
      setMangaZoom(mangaState.zoom + (e.key === "-" ? -0.1 : 0.1));
      return;
    }
    if (!e.target.closest("#translatorPanel") && ["PageDown", "PageUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      scrollReading(mangaStage, e.key);
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const rtl = mangaState.mode === "horizontal" && mangaState.rtl;
      const forward = e.key === (rtl ? "ArrowLeft" : "ArrowRight");
      navigateManga(forward ? 1 : -1);
      return;
    }
    if (e.key === "ArrowDown" || e.key === " ") {
      e.preventDefault();
      navigateManga(1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      navigateManga(-1);
      return;
    }
  }

  if (e.key === "Escape") {
    closeLightbox();
    folderModal.classList.remove("active");
    moveModal.classList.remove("active");
    closeActionMenus();
    closeDescriptionModal();
    closeFolderCoverPicker();
    closeFolderActionsModal();
    if (configModal.style.display === "flex") {
      if ($("cancelConfig").style.display !== "none")
        configModal.style.display = "none";
    }
  }
  if (lightbox.classList.contains("active") && e.key === "ArrowLeft")
    navigateLightbox(-1);
  if (lightbox.classList.contains("active") && e.key === "ArrowRight")
    navigateLightbox(1);
};
function closeLightbox() {
  const artworkOpener = artworkLightboxOpener;
  artworkLightboxOpener = null;
  if (artworkOpener && lightbox.classList.contains("active")) requestAnimationFrame(() => {
    if (document.documentElement.dataset.concealed === "true" ||
        lightbox.classList.contains("active") || libraryTabs.active.id !== artworkOpener.tabId) return;
    const pane = libraryPaneView?.get(artworkOpener.tabId)?.element;
    const card = pane?.querySelector('[data-artwork-id="' + CSS.escape(artworkOpener.id) + '"] .file-name');
    (card || pane)?.focus({ preventScroll: true });
  });
  const closingFile = currentLightboxFile(),
    closingVideo = lightboxInner.querySelector("video");
  if (
    lightbox.classList.contains("active") &&
    closingFile &&
    closingVideo &&
    closingVideo.readyState >= 1 &&
    Number.isFinite(closingVideo.currentTime)
  ) {
    void updateDoc(doc(db, "vault_files", closingFile.id), {
      playbackPosition: closingVideo.ended ? 0 : closingVideo.currentTime,
    }).catch(() => {});
  }
  lightboxGeneration++;
  clearTimeout(lightboxPrefetchTimer);
  if (lightboxReading) {
    const { controller, observer, url } = lightboxReading;
    saveLightboxReadingPosition();
    controller.abort();
    observer?.disconnect();
    if (url) URL.revokeObjectURL(url);
    lightboxReading = null;
    $("lbReadingControls").hidden = true;
  }
  if (document.fullscreenElement === lightbox)
    document.exitFullscreen?.().catch(() => {});
  lightbox.classList.remove("active");
  lightboxInner.classList.remove("zoomed", "original-size", "reading-image");
  lightboxInner.querySelectorAll("video, audio").forEach((media) => {
    media.pause();
    media.removeAttribute("src");
    media.load();
  });
  lightboxInner.querySelectorAll("iframe").forEach((frame) => {
    frame.src = "about:blank";
  });
  lightboxInner.innerHTML = "";
  lightboxInfo.innerHTML = "";
  lightboxFilmstrip.innerHTML = "";
  lightboxTitle.textContent = "Visualizador";
  lightboxType.textContent = "Arquivo";
  lightboxPosition.textContent = "";
  if (lightboxVideoUrl) URL.revokeObjectURL(lightboxVideoUrl);
  lightboxVideoUrl = null;
}

const privacy = installPrivacy({
  closeMedia: () => {
    privateVaultUI?.lock();
    closeLightbox();
    closeMangaReader();
    document.querySelectorAll("iframe").forEach((frame) => {
      frame.src = "about:blank";
    });
  },
});
createSubfolderBtn.title = "Criar subpasta (Ctrl+Shift+N)";
createSubfolderBtn.setAttribute(
  "aria-keyshortcuts",
  "Control+Shift+N Meta+Shift+N",
);

// ??? Manga reader ?????????????????????????????????????????
function openMangaReader(startFile = null, { useLibraryScope = true } = {}) {
  const folderId = startFile
    ? normalizeFolderId(startFile.folderId)
    : navState.folderId;
  const pages = getMangaPages(folderId, useLibraryScope);
  if (!pages.length) {
    showToast("Esta pasta nao tem imagens para leitura", "error");
    return;
  }

  mangaTranslator?.dispose();
  mangaTranslator = null;
  disposeMangaImages();
  mangaPreloader?.dispose();

  mangaState.pages = pages;
  mangaState.index = startFile
    ? Math.max(
        0,
        pages.findIndex((page) => page.id === startFile.id),
      )
    : lastImageRead(pages);
  if (mangaState.index < 0 && !startFile)
    mangaState.index = pages.findIndex((file) => file.mangaProgress);
  if (mangaState.index < 0) mangaState.index = 0;
  const page = pages[mangaState.index];
  mangaState.resolvePreference = readingPreferenceResolver(mangaDefaults());
  mangaState.preference = mangaState.resolvePreference(page, mangaDimensions(page));
  mangaState.fit = mangaState.preference.fit;
  mangaState.mode = mangaLayout(mangaDimensions(page));
  mangaState.autoDecide = true;
  mangaPreloader = createMangaPreloader(
    pages,
    preloadMangaPage,
    mangaState.index,
  );
  mangaTitle.textContent = getFolderPathLabel(folderId) || "Raiz";
  mangaReader.classList.add("active");
  $("viewManga")?.classList.add("active");
  mangaTranslator = createMangaTranslator({
    pages,
    preloader: mangaPreloader,
    accountFor: (file) => {
      const slot = recordAccountSlot(file);
      const account = isDriveAccountSlot(slot) && driveManager?.getAccount(slot);
      return JSON.stringify([
        slot,
        account?.persistentId ||
          account?.email?.toLowerCase() ||
          account?.rootFolderId ||
          "local",
      ]);
    },
    resize: resizeMangaImages,
  });
  mangaReadingOptions.open = false;
  renderMangaReader(imagePosition(page));
}

function getMangaPages(folderId, useLibraryScope = true) {
  const firestoreFolderId = toLocalFolderId(folderId);
  return files
    .filter(
      (file) =>
        isActiveFile(file) &&
        file.fileType === "image" &&
        (matchesAccountView(file) ||
          (useLibraryScope && libraryTabs.active.includeLinkedAccounts && folderId === navState.folderId)) &&
        (!useLibraryScope || libraryTabs.active.linkedAccountFilter === "all" ||
          recordAccountSlot(file) === libraryTabs.active.linkedAccountFilter) &&
        (file.folderId || null) === firestoreFolderId,
    )
    .sort(comparePageFiles);
}

function mangaDimensions(page, image) {
  return {
    width: Number(image?.dataset.naturalWidth || page.width || page.mediaWidth) || 800,
    height: Number(image?.dataset.naturalHeight || page.height || page.mediaHeight) || 1200,
  };
}

function mangaDefaults() {
  const previous = localStorage.getItem("vault_manga_fit");
  return {
    fit: previous === "page" ? "screen" : previous || "auto",
    layout: localStorage.getItem("vault_manga_mode") || "auto",
  };
}

function mangaLayout({ width, height }) {
  const { layout, threshold } = mangaState.preference;
  if (mangaState.fit === "continuous") return "vertical";
  if (layout !== "auto") return layout;
  return mangaState.fit === "auto" && classifyImage(width, height, threshold) === "strip"
    ? "vertical" : "horizontal";
}

function selectedMangaImage() {
  return mangaStage.querySelector(`img[data-page-index="${mangaState.index}"]`);
}

function renderMangaReader(anchor = null) {
  disposeMangaImages();
  mangaStage.className = `manga-stage ${mangaState.mode}`;
  mangaReader.style.setProperty("--manga-zoom", String(mangaState.zoom));
  mangaModeHorizontal.classList.toggle(
    "active",
    mangaState.mode === "horizontal",
  );
  mangaModeVertical.classList.toggle("active", mangaState.mode === "vertical");

  if (mangaState.mode === "vertical") {
    mangaStage.innerHTML = mangaState.pages
      .map(
        (page, index) => `
      <figure class="manga-page-stack" data-index="${index}">
        <div class="manga-image"><img data-page-index="${index}" alt="${esc(page.name)}" decoding="async" /></div>
        <span class="manga-page-status" role="status">Carregando...</span>
        <figcaption>${index + 1}. ${esc(page.name)}</figcaption>
      </figure>
    `,
      )
      .join("");
    mangaPrev.disabled = true;
    mangaNext.disabled = true;
  } else {
    const page = mangaState.pages[mangaState.index];
    mangaStage.innerHTML = `
      <figure class="manga-page-single">
        <div class="manga-image"><img data-page-index="${mangaState.index}" alt="${esc(page.name)}" decoding="async" /></div>
        <span class="manga-page-status" role="status">Carregando...</span>
        <figcaption>${esc(page.name)}</figcaption>
      </figure>`;
    mangaPrev.disabled = mangaState.index <= 0;
    mangaNext.disabled = mangaState.index >= mangaState.pages.length - 1;
  }

  mangaStage.scrollTop = 0;
  mangaStage.scrollLeft = 0;
  loadMangaImages();
  const image = selectedMangaImage();
  const startOnPage = mangaState.mode === "vertical" && mangaState.index > 0;
  if (anchor || startOnPage)
    restoreReadingAnchor(mangaStage, image, anchor || { y: 0 }, startOnPage);
  mangaState.pendingAnchor = anchor;
  updateMangaCounter();
  updateMangaReadingProgress();
  mangaTranslator?.navigate(mangaState.index, true);
}

function sizeMangaImage(image, { width, height }, space) {
  const file = mangaState.pages[Number(image.dataset.pageIndex)];
  const preference = mangaState.mode === "vertical"
    ? mangaState.resolvePreference(file, { width, height })
    : mangaState.preference;
  const base = imageReadingWidth({
    width, height, ...space, spaceY: space.spaceY - 32, manga: true,
    fit: mangaState.fit, limit: preference.width,
    threshold: preference.threshold,
    fullscreen: document.fullscreenElement === mangaReader,
  });
  image.style.setProperty("--manga-page-width", `${base}px`);
  image.style.aspectRatio = `${width} / ${height}`;
  image.dataset.baseScale = String(base / width);
}

function updateMangaControls() {
  const current = mangaStage.querySelector(
    `img[data-page-index="${mangaState.index}"]`,
  );
  const scale = Number(current?.dataset.baseScale || 1);
  $("mangaZoomLabel").textContent =
    `${Math.round(scale * mangaState.zoom * 100)}%`;
  $("mangaFit").value = mangaState.fit || "width";
  mangaZoomOut.disabled = mangaState.zoom <= 0.1;
  mangaZoomIn.disabled = mangaState.zoom >= 4;
  const horizontal = mangaState.mode === "horizontal";
  mangaReader.toggleAttribute("data-manga-rtl", horizontal && mangaState.rtl);
  mangaReadingDirection.hidden = !horizontal;
  mangaReadingDirection.setAttribute("aria-pressed", String(mangaState.rtl));
  mangaReadingDirection.textContent = mangaState.rtl ? "D → E" : "E → D";
}

$("mangaFit").onchange = (event) => {
  mangaState.autoDecide = false;
  const image = selectedMangaImage();
  const anchor = readingAnchor(mangaStage, image);
  mangaState.fit = event.target.value;
  mangaState.preference.fit = mangaState.fit;
  if (mangaState.fit === "auto" || mangaState.fit === "continuous") {
    mangaState.preference.layout = "auto";
    localStorage.setItem("vault_manga_mode", "auto");
  }
  mangaState.zoom = 1;
  localStorage.setItem("vault_manga_fit", mangaState.fit);
  mangaReader.style.setProperty("--manga-zoom", "1");
  const mode = mangaLayout(mangaDimensions(mangaState.pages[mangaState.index], image));
  if (mode !== mangaState.mode) {
    mangaState.mode = mode;
    renderMangaReader(anchor);
  } else resizeMangaImages(anchor);
};
$("mangaZoomReset").onclick = () => setMangaZoom(1);

async function preloadMangaPage(page, signal) {
  let blob;
  let url = "";
  let release = () => {};
  try {
    if (isGoogleDriveRecord(page)) {
      blob = await fetchStoredBlob(page, signal);
      url = URL.createObjectURL(blob);
      release = () => URL.revokeObjectURL(url);
    } else {
      url =
        page.url ||
        (page.cloudPublicId && cloudName
          ? `https://res.cloudinary.com/${cloudName}/image/upload/${page.cloudPublicId}`
          : "");
    }
    if (!url) throw new Error("Imagem sem endereco de origem");
    const preview = new Image();
    await new Promise((resolve, reject) => {
      const finish = (error) => {
        signal?.removeEventListener("abort", abort);
        preview.onload = preview.onerror = null;
        if (error) reject(error);
        else resolve();
      };
      const abort = () => {
        finish(signal.reason);
        preview.removeAttribute("src");
      };
      signal?.throwIfAborted();
      signal?.addEventListener("abort", abort, { once: true });
      preview.decoding = "async";
      preview.onload = () => finish();
      preview.onerror = () => finish(new Error("Não foi possível carregar a imagem"));
      preview.src = url;
    });
    return {
      url,
      blob,
      release,
      width: preview.naturalWidth,
      height: preview.naturalHeight,
    };
  } catch (error) {
    release();
    throw error;
  }
}

function loadMangaImages() {
  const pages = mangaState.pages;
  const preloader = mangaPreloader;
  const displayed = new Map();
  nearbyMangaImages = new Set();
  const unload = (image) => {
    const attempt = displayed.get(image);
    displayed.delete(image);
    image.onload = image.onerror = null;
    image.removeAttribute("src");
    if (attempt?.objectUrl) URL.revokeObjectURL(attempt.objectUrl);
  };
  const load = async (image) => {
    if (displayed.has(image)) return;
    const attempt = { objectUrl: "" };
    displayed.set(image, attempt);
    const isCurrent = () => displayed.get(image) === attempt;
    const index = Number(image.dataset.pageIndex);
    const status = image.closest("figure").querySelector(".manga-page-status");
    status.textContent = "Carregando...";
    image.onload = () => {
      if (!isCurrent() || !image.naturalWidth) return;
      const current = selectedMangaImage();
      const vertical = mangaState.mode === "vertical";
      const anchor = vertical
        ? readingAnchor(mangaStage, image)
        : mangaState.pendingAnchor || readingAnchor(mangaStage, current);
      const top = vertical ? mangaStage.getBoundingClientRect().top : 0;
      const before = vertical && image.closest("figure").getBoundingClientRect();
      const inside = before && before.top < top && before.bottom > top &&
        image.getBoundingClientRect().bottom > top;
      const atEnd = vertical && mangaStage.scrollTop > 0 &&
        mangaStage.scrollHeight - mangaStage.clientHeight - mangaStage.scrollTop <= 1;
      image.dataset.naturalWidth = image.naturalWidth;
      image.dataset.naturalHeight = image.naturalHeight;
      if (current === image && mangaState.autoDecide &&
        (!vertical || (before.bottom > top && before.top < top + mangaStage.clientHeight))) {
        mangaState.autoDecide = false;
        const dimensions = mangaDimensions(pages[index], image);
        mangaState.preference = readingPreferences(pages[index], dimensions, mangaDefaults());
        mangaState.fit = mangaState.preference.fit;
        const mode = mangaLayout(dimensions);
        if (mode !== mangaState.mode) {
          mangaState.mode = mode;
          renderMangaReader(anchor);
          return;
        }
      }
      sizeMangaImage(image, mangaDimensions(pages[index], image), viewportSpace(mangaStage));
      if (current === image) mangaState.pendingAnchor = null;
      status.hidden = true;
      if (!vertical) restoreReadingAnchor(mangaStage, current, anchor);
      else {
        // A resize may move the viewport's content, but a neighbour's load
        // must never scroll back to the previously selected page.
        if (atEnd) mangaStage.scrollTop = mangaStage.scrollHeight;
        else if (inside && anchor?.y > 0) {
          const bounds = image.getBoundingClientRect();
          mangaStage.scrollTop += bounds.top + bounds.height * anchor.y - top;
        } else if (before.bottom <= top) {
          mangaStage.scrollTop += image.closest("figure").getBoundingClientRect().height - before.height;
        }
        queueMangaScrollUpdate();
      }
      updateMangaControls();
      updateMangaReadingProgress();
    };
    const fail = () => {
      if (!isCurrent()) return;
      status.replaceChildren();
      const retry = document.createElement("button");
      retry.className = "manga-btn";
      retry.textContent = "Tentar novamente";
      retry.onclick = () => {
        unload(image);
        preloader.retry(index);
        load(image);
      };
      status.append("Nao foi possivel carregar a imagem. ", retry);
    };
    image.onerror = fail;
    try {
      const { url, blob } = await preloader.request(index, false);
      if (!isCurrent()) return;
      if (blob) attempt.objectUrl = URL.createObjectURL(blob);
      image.src = attempt.objectUrl || url;
    } catch (error) {
      if (!isCurrent()) return;
      if (error.name === "AbortError") unload(image);
      else fail();
    }
  };
  const observer = globalThis.IntersectionObserver && new IntersectionObserver(
    (entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (isIntersecting) {
          nearbyMangaImages.add(target);
          load(target);
        } else {
          nearbyMangaImages.delete(target);
          unload(target);
        }
      });
      queueMangaScrollUpdate();
    },
    { root: mangaStage, rootMargin: "600px 0px" },
  );
  const space = viewportSpace(mangaStage);
  mangaStage.querySelectorAll("img[data-page-index]").forEach((image) => {
    const page = pages[Number(image.dataset.pageIndex)];
    sizeMangaImage(image, mangaDimensions(page), space);
    if (!observer || mangaState.mode === "horizontal") {
      nearbyMangaImages.add(image);
      load(image);
    }
    else observer.observe(image);
  });
  disposeMangaImages = () => {
    observer?.disconnect();
    displayed.forEach((_, image) => unload(image));
  };
}

function resizeMangaImages(anchor) {
  if (!mangaReader.classList.contains("active")) return;
  const current = selectedMangaImage();
  const position = anchor && "y" in anchor ? anchor : readingAnchor(mangaStage, current);
  const space = viewportSpace(mangaStage);
  mangaStage.querySelectorAll("img").forEach((image) => {
    const page = mangaState.pages[Number(image.dataset.pageIndex)];
    sizeMangaImage(image, mangaDimensions(page, image), space);
  });
  restoreReadingAnchor(mangaStage, current, position, mangaState.mode === "vertical" && mangaState.index > 0);
  updateMangaControls();
  updateMangaReadingProgress();
}
window.addEventListener("resize", resizeMangaImages);

function syncMangaFullscreen() {
  const active = document.fullscreenElement === mangaReader;
  mangaFullscreen.setAttribute("aria-pressed", String(active));
  mangaFullscreen.classList.toggle("active", active);
  mangaFullscreen.title = active ? "Sair da tela cheia (F)" : "Tela cheia (F)";
  if (active && !mangaReader.classList.contains("active")) {
    void toggleFullscreen(mangaReader);
    return;
  }
  resizeMangaImages();
}
mangaReader.addEventListener("fullscreenchange", syncMangaFullscreen);

function updateMangaCounter() {
  mangaCounter.textContent = `${mangaState.index + 1} / ${mangaState.pages.length}`;
  updateMangaControls();
}

function setMangaMode(mode) {
  const anchor = readingAnchor(mangaStage, selectedMangaImage());
  mangaState.mode = mode;
  mangaState.autoDecide = false;
  mangaState.preference.layout = mode;
  if (mode === "horizontal" && mangaState.fit === "continuous") {
    mangaState.fit = "width";
    mangaState.preference.fit = "width";
    localStorage.setItem("vault_manga_fit", "width");
  }
  localStorage.setItem("vault_manga_mode", mode);
  renderMangaReader(anchor);
}

function scrollReading(stage, key) {
  if (key === "Home" || key === "End") {
    stage.scrollTop = key === "Home" ? 0 : stage.scrollHeight;
    return;
  }
  const forward = key === "ArrowDown" || key === "PageDown";
  const step = key.startsWith("Arrow") ? Math.min(90, stage.clientHeight / 5) : stage.clientHeight * 0.82;
  stage.scrollBy({ top: forward ? step : -step, behavior: preferredScrollBehavior() });
}

function navigateManga(direction) {
  if (mangaState.mode === "vertical") {
    mangaStage.scrollBy({
      top: direction * Math.max(320, mangaStage.clientHeight * 0.82),
      behavior: preferredScrollBehavior(),
    });
    return;
  }
  const next = mangaState.index + direction;
  if (next < 0 || next >= mangaState.pages.length) return;
  saveMangaPosition();
  mangaState.index = next;
  const page = mangaState.pages[next];
  mangaState.preference = readingPreferences(page, mangaDimensions(page), mangaDefaults());
  mangaState.fit = mangaState.preference.fit;
  mangaState.mode = mangaLayout(mangaDimensions(page));
  mangaState.autoDecide = true;
  mangaPreloader?.focus(next);
  renderMangaReader(imagePosition(page));
}

function setMangaZoom(nextZoom) {
  const image = selectedMangaImage();
  const anchor = readingAnchor(mangaStage, image);
  mangaState.zoom = Math.max(
    0.1,
    Math.min(4, Math.round(nextZoom * 100) / 100),
  );
  localStorage.setItem("vault_manga_zoom", String(mangaState.zoom));
  mangaReader.style.setProperty("--manga-zoom", String(mangaState.zoom));
  restoreReadingAnchor(mangaStage, image, anchor, mangaState.mode === "vertical" && mangaState.index > 0);
  updateMangaControls();
  updateMangaReadingProgress();
}

function updateMangaIndexFromScroll() {
  if (mangaState.mode !== "vertical") return;
  let closestIndex = mangaState.index;
  const stage = mangaStage.getBoundingClientRect();
  let mostVisible = 0;
  nearbyMangaImages.forEach((page) => {
    const rect = page.getBoundingClientRect();
    const visible =
      Math.min(rect.bottom, stage.bottom) - Math.max(rect.top, stage.top);
    if (visible > mostVisible) {
      mostVisible = visible;
      closestIndex = Number(page.dataset.pageIndex);
    }
  });
  if (closestIndex === mangaState.index) return;
  mangaState.index = closestIndex;
  mangaPreloader?.focus(closestIndex);
  mangaTranslator?.navigate(closestIndex);
  updateMangaCounter();
}

function updateMangaReadingProgress() {
  const output = $("mangaReadingProgress");
  output.hidden = mangaStage.scrollHeight <= mangaStage.clientHeight + 1;
  if (!output.hidden) output.value = `${Math.round(scrollProgress(mangaStage) * 100)}%`;
}

function saveMangaPosition() {
  if (!mangaReader.classList.contains("active")) return;
  const image = selectedMangaImage();
  if (image?.dataset.naturalWidth && image.clientHeight > mangaStage.clientHeight)
    rememberImagePosition(mangaState.pages[mangaState.index], readingAnchor(mangaStage, image));
}

function queueMangaScrollUpdate() {
  if (mangaScrollFrame) return;
  mangaScrollFrame = requestAnimationFrame(() => {
    mangaScrollFrame = 0;
    if (!mangaReader.classList.contains("active")) return;
    updateMangaIndexFromScroll();
    updateMangaReadingProgress();
    clearTimeout(mangaPositionTimer);
    mangaPositionTimer = setTimeout(saveMangaPosition, 250);
  });
}

function closeMangaReader() {
  clearTimeout(mangaPositionTimer);
  saveMangaPosition();
  if (mangaReader.classList.contains("active") && mangaState.pages.length) {
    const page = mangaState.pages[mangaState.index];
    if (page) {
      const changes = mangaState.pages
        .filter(
          (f) =>
            f.folderId === page.folderId && f.mangaProgress && f.id !== page.id,
        )
        .map((f) => ({
          collection: "vault_files",
          id: f.id,
          data: { mangaProgress: null },
        }));
      changes.push({
        collection: "vault_files",
        id: page.id,
        data: {
          mangaProgress:
            mangaState.index < mangaState.pages.length - 1 ||
              (mangaState.mode === "vertical" && scrollProgress(mangaStage) > 0 &&
                scrollProgress(mangaStage) < 0.98)
              ? { index: mangaState.index, folderId: page.folderId }
              : null,
          lastViewedAt: serverTimestamp(),
        },
      });
      void updateCatalogBatch(db, changes).catch(() => {});
    }
  }
  mangaTranslator?.dispose();
  mangaTranslator = null;
  disposeMangaImages();
  mangaPreloader?.dispose();
  mangaPreloader = null;
  if (document.fullscreenElement === mangaReader)
    void toggleFullscreen(mangaReader);
  mangaReader.classList.remove("active");
  $("viewManga")?.classList.remove("active");
  mangaStage.innerHTML = "";
}

mangaModeHorizontal.onclick = () => setMangaMode("horizontal");
mangaModeVertical.onclick = () => setMangaMode("vertical");
mangaReadingDirection.onclick = () => {
  mangaState.rtl = !mangaState.rtl;
  localStorage.setItem("vault_manga_direction", mangaState.rtl ? "rtl" : "ltr");
  updateMangaControls();
};
mangaPrev.onclick = () => navigateManga(-1);
mangaNext.onclick = () => navigateManga(1);
mangaZoomOut.onclick = () => setMangaZoom(mangaState.zoom - 0.1);
mangaZoomIn.onclick = () => setMangaZoom(mangaState.zoom + 0.1);
mangaFullscreen.onclick = () => toggleFullscreen(mangaReader);
mangaClose.onclick = closeMangaReader;
mangaStage.addEventListener("scroll", queueMangaScrollUpdate, { passive: true });
window.addEventListener("pagehide", saveMangaPosition);
$("mangaReadingOptions").innerHTML = readingOptions();
const mangaReadingOptions = $("mangaReadingOptions").querySelector("details");
mangaReadingOptions.addEventListener("toggle", () => resizeMangaImages());
bindReadingOptions(
  mangaReadingOptions,
  () => {
    const file = mangaState.pages[mangaState.index];
    if (!file) return {};
    const dimensions = mangaDimensions(file, selectedMangaImage());
    const { width, threshold } = mangaState.resolvePreference(file, dimensions);
    return {
      file,
      dimensions,
      preference: { ...mangaState.preference, width, threshold },
    };
  },
  (preference) => {
    const image = selectedMangaImage();
    const anchor = readingAnchor(mangaStage, image);
    mangaState.resolvePreference = readingPreferenceResolver(mangaDefaults());
    mangaState.autoDecide = false;
    mangaState.preference = preference;
    mangaState.fit = preference.fit;
    const mode = mangaLayout(mangaDimensions(mangaState.pages[mangaState.index], image));
    if (mode !== mangaState.mode) {
      mangaState.mode = mode;
      renderMangaReader(anchor);
    } else resizeMangaImages(anchor);
  },
  mangaDefaults,
);

// ??? Upload ???????????????????????????????????????????????
function requestUpload() {
  if (!persistentAuthApiUrl && !googleClientId) {
    openConfigModal(true);
    showToast("Configure o Google Drive para enviar arquivos.");
    return;
  }
  const connected =
    driveManager?.getAccounts().filter((account) => account.connected) || [];
  if (!connected.length) {
    openAccountsModal();
    showToast("Conecte uma conta do Drive antes de adicionar arquivos.");
    return;
  }
  const folder =
    navState.folderId === ROOT_ID ? null : getFolder(navState.folderId);
  const requiredSlot = folder
    ? recordAccountSlot(folder)
    : activeAccountView !== "all"
      ? activeAccountView
      : "";
  const hasLinkedDestination =
    folderAccounts(folder || {}).length > 1 &&
    folderAccounts(folder).some((slot) => driveManager.isConnected(slot));
  if (requiredSlot === "legacy" && !hasLinkedDestination) {
    showToast("Migre esta pasta para o Drive antes de adicionar arquivos.");
    return;
  }
  if (
    requiredSlot &&
    !driveManager.isConnected(requiredSlot) &&
    !hasLinkedDestination
  ) {
    openAccountsModal();
    showToast(`Reconecte ${slotTag(requiredSlot)} para enviar arquivos aqui.`);
    return;
  }
  fileInput.click();
}

document.addEventListener("click", (event) => {
  if (event.target.closest("[data-upload]")) requestUpload();
});
fileInput.onchange = (e) => handleFiles(Array.from(e.target.files));

async function handleFiles(fileList) {
  if (!db || !driveManager) {
    showToast("Configure o Google Drive antes de enviar arquivos.", "error");
    return;
  }
  if (!fileList.length) return;
  let destination;
  try {
    const folder = getFolder(navState.folderId);
    const bytes =
      folder?.uploadPolicy === "most_free"
        ? Math.max(...Array.from(fileList, (file) => file.size))
        : Array.from(fileList).reduce((sum, file) => sum + file.size, 0);
    destination = await resolveUploadDestination(bytes);
  } catch (error) {
    showToast(error.message, "error");
    fileInput.value = "";
    return;
  }
  const uniqueFiles = [];
  let sendAllDuplicates = false;
  showToast("Analisando arquivos...");
  for (const file of fileList) {
    let duplicate = false;
    if (!sendAllDuplicates) {
      duplicate = isUploadDuplicate(file);
      if (!duplicate && hasPotentialUploadHashDuplicate(file))
        duplicate = isUploadDuplicate(file, await getOrComputeUploadHash(file));
    }
    if (duplicate) {
      const decision = await openConfirmDialog({
        title: "Possível duplicado",
        message: `Já existe um arquivo igual ou muito parecido com "${file.name}". Enviar mesmo assim?`,
        confirmText: "Enviar assim mesmo",
        applyToAllLabel:
          "Aplicar ‘Enviar assim mesmo’ a todos os possíveis duplicados deste envio",
      });
      if (!decision.confirmed) continue;
      sendAllDuplicates = decision.applyToAll;
    }
    uniqueFiles.push(file);
  }
  if (!uniqueFiles.length) {
    fileInput.value = "";
    return;
  }
  let uploadPlan;
  const uploadFolder = getFolder(destination.folderId);
  if (
    uploadFolder?.uploadPolicy === "most_free" &&
    folderAccounts(uploadFolder).length > 1
  ) {
    try {
      uploadPlan = planUploadAccounts(
        uploadFolder,
        driveManager.getAccounts(),
        activeAccountView,
        uniqueFiles,
      );
    } catch (error) {
      showToast(error.message, "error");
      fileInput.value = "";
      return;
    }
    const counts = new Map();
    uploadPlan.forEach((slot) => counts.set(slot, (counts.get(slot) || 0) + 1));
    destination.label = [...counts]
      .map(([slot, count]) => `${count} arquivo(s) em ${accountLabel(slot)}`)
      .join("; ");
  }
  const destinationConfirmed = await openConfirmDialog({
    title: "Confirmar destino do upload",
    message: `${uniqueFiles.length} arquivo(s) serão enviados para ${destination.label}. Continuar?`,
    confirmText: "Enviar",
  });
  if (!destinationConfirmed) {
    fileInput.value = "";
    return;
  }
  fileInput.value = "";
  let completedUploads = 0;
  const batchFingerprints = new Map();
  const destinationAccounts = new Map(
    driveManager.getAccounts().map((account) => [account.slot, account]),
  );
  const cancelled = await runUploadBatch(
    uniqueFiles,
    async (file, batchSignal) => {
      const accountSlot = uploadPlan?.get(file) || destination.accountSlot;
      if (
        await uploadOneFile(
          file,
          accountSlot,
          accountSlot === destination.accountSlot
            ? destination.driveParentId
            : null,
          destination.folderId,
          {
            batchFingerprints,
            batchSignal,
            account: destinationAccounts.get(accountSlot),
          },
        )
      )
        completedUploads++;
    },
    uniqueFiles.every((file) => file.size <= SMALL_UPLOAD_LIMIT)
      ? SMALL_UPLOAD_CONCURRENCY
      : UPLOAD_CONCURRENCY,
  );
  const failedUploads = uniqueFiles.length - completedUploads;
  showToast(
    cancelled
      ? `${completedUploads} enviado(s) · lote cancelado`
      : `${completedUploads} enviado(s)${failedUploads ? ` · ${failedUploads} com erro ou cancelado(s)` : ""}`,
    cancelled ? undefined : failedUploads ? "error" : "success",
  );
}

async function runUploadBatch(items, worker, concurrency) {
  const controller = new AbortController();
  uploadBatches.add(controller);
  try {
    await runLimitedQueue(
      items,
      (item) => {
        if (!controller.signal.aborted) return worker(item, controller.signal);
      },
      concurrency,
    );
    return controller.signal.aborted;
  } finally {
    uploadBatches.delete(controller);
  }
}

async function chooseAccountSlot(title = "Escolher conta do Drive") {
  const connected =
    driveManager?.getAccounts().filter((account) => account.connected) || [];
  if (!connected.length)
    throw new Error("Conecte uma conta do Drive para continuar.");
  if (
    activeAccountView !== "all" &&
    driveManager.isConnected(activeAccountView)
  )
    return activeAccountView;
  if (connected.length === 1) return connected[0].slot;
  const lastUsed = localStorage.getItem(LAST_UPLOAD_ACCOUNT_KEY);
  const preferred = connected.some((account) => account.slot === lastUsed)
    ? lastUsed
    : connected[0].slot;
  const values = await openFieldsDialog({
    title,
    confirmText: "Continuar",
    fields: [
      {
        name: "accountSlot",
        label: "Conta",
        type: "select",
        value: preferred,
        options: connected.map((account) => ({
          value: account.slot,
          label: accountLabel(account.slot),
        })),
      },
    ],
  });
  if (!values) throw new Error("Operação cancelada");
  return values.accountSlot;
}

async function resolveUploadDestination(bytes = 0) {
  const folder =
    navState.folderId === ROOT_ID ? null : getFolder(navState.folderId);
  let accountSlot;
  if (folder && folderAccounts(folder).length > 1) {
    const accounts = driveManager.getAccounts();
    accountSlot = chooseUploadAccount(
      folder,
      accounts,
      activeAccountView,
      bytes,
    );
    const activeUnavailable =
      activeAccountView !== "all" &&
      !accounts.some((a) => a.slot === activeAccountView && a.connected);
    if (folder.uploadPolicy === "ask" || activeUnavailable) {
      const choices = accounts.filter(
        (a) =>
          a.connected &&
          folderAccounts(folder).includes(a.slot) &&
          (!a.quota?.limit ||
            Number(a.quota.limit) - Number(a.quota.usage || 0) >= bytes),
      );
      const answer = await openFieldsDialog({
        title: activeUnavailable
          ? "Conta ativa indisponível. Escolha outra conta vinculada"
          : "Enviar para qual conta vinculada?",
        fields: [
          {
            name: "slot",
            label: "Conta de destino",
            type: "select",
            value: accountSlot,
            options: choices.map((a) => ({
              value: a.slot,
              label: accountLabel(a.slot),
            })),
          },
        ],
      });
      if (!answer) throw new Error("Envio cancelado.");
      accountSlot = answer.slot;
    }
  } else
    accountSlot = folder
      ? recordAccountSlot(folder)
      : await chooseAccountSlot("Enviar arquivos para qual conta?");
  if (accountSlot === "legacy")
    throw new Error(
      "Migre esta pasta para o Drive antes de enviar novos arquivos",
    );
  if (!driveManager.isConnected(accountSlot))
    throw new Error(
      `${slotTag(accountSlot)} não está disponível. Reconecte ${driveManager.getAccount(accountSlot)?.email || "a conta"} antes de enviar arquivos.`,
    );
  const driveParentId = folder
    ? await ensureFolderOnDrive(folder, accountSlot)
    : await driveManager.ensureRootFolder(accountSlot);
  localStorage.setItem(LAST_UPLOAD_ACCOUNT_KEY, accountSlot);
  return {
    accountSlot,
    driveParentId,
    folderId: folder?.id || null,
    label: formatDriveDestination(accountSlot, folder?.id || null),
  };
}

function formatDriveDestination(accountSlot, folderId = null) {
  const path = folderId ? getFolderPathLabel(folderId) : "Raiz";
  return `${accountFullLabel(accountSlot)} / VAULT${path && path !== "Raiz" ? ` / ${path}` : ""}`;
}

async function getOrComputeUploadHash(file, signal) {
  if (uploadHashes.has(file)) return uploadHashes.get(file);
  try {
    const hash = await hashBrowserFile(file, signal);
    uploadHashes.set(file, hash);
    return hash;
  } catch (e) {
    if (signal?.aborted) throw e;
    console.warn("Nao foi possivel calcular hash", e);
    uploadHashes.set(file, "");
    return "";
  }
}

function isUploadDuplicate(file, contentHash = "") {
  return files.some((existing) => {
    if (existing.deletedAt) return false;
    if (contentHash && existing.contentHash === contentHash) return true;
    return (
      (existing.name || "").toLowerCase() === file.name.toLowerCase() &&
      (existing.size || 0) === file.size &&
      (existing.fileType || "") === getFileType(file)
    );
  });
}

function hasPotentialUploadHashDuplicate(file) {
  return files.some(
    (existing) =>
      !existing.deletedAt &&
      !!existing.contentHash &&
      (!Number(existing.size || 0) || Number(existing.size) === file.size),
  );
}

function scheduleUploadItemRemoval(itemEl, delay = 2200) {
  setTimeout(() => {
    if (itemEl.dataset.status === "active")
      itemEl.dataset.status = itemEl.classList.contains("upload-error")
        ? "error"
        : "complete";
    updateActivityCenter();
  }, delay);
}

function updateActivityCenter() {
  if (!uploadList) return;
  const items = [...uploadList.querySelectorAll(".upload-item")];
  const active = items.filter((item) => item.dataset.status === "active").length;
  const paused = items.filter((item) => item.dataset.status === "paused").length;
  const errors = items.filter(
    (item) =>
      item.dataset.status === "error" ||
      item.classList.contains("upload-error"),
  ).length;
  const pending = active + paused + errors;
  activityCount.textContent = String(pending);
  activityCount.hidden = pending === 0;
  const summary = [
    active && `${active} em andamento`,
    paused && `${paused} aguardando conexão`,
    errors && `${errors} com erro`,
  ].filter(Boolean);
  activitySummary.textContent = summary.length
    ? summary.join(" · ")
    : items.length
      ? `${items.length} concluída(s)`
      : "Nenhuma atividade";
  retryUploadsBtn.hidden = !failedUploadRetries.size;
}

function setActivityCenterOpen(open) {
  uploadPanel.style.display = open ? "flex" : "none";
  activityCenterBtn?.setAttribute("aria-expanded", String(open));
}

function markActivityError(item) {
  item.dataset.status = "error";
  item.classList.add("upload-error");
  setActivityCenterOpen(true);
}

function isRetryableUploadError(error) {
  return (
    error instanceof TypeError ||
    error?.cause instanceof TypeError ||
    ["upload_network", "upload_session_expired"].includes(error?.code) ||
    error?.status === 429 ||
    error?.status >= 500
  );
}

async function waitForUploadConnection(signal, onWaiting, delay = 0) {
  signal.throwIfAborted();
  const wait = (milliseconds) => new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("online", resume);
      signal.removeEventListener("abort", abort);
    };
    const resume = () => {
      cleanup();
      resolve();
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    const timer = milliseconds ? setTimeout(resume, milliseconds) : undefined;
    window.addEventListener("online", resume, { once: true });
    signal.addEventListener("abort", abort, { once: true });
  });
  if (delay && navigator.onLine !== false) {
    onWaiting("A conexão falhou. Tentando novamente…");
    await wait(delay);
  }
  while (navigator.onLine === false) {
    onWaiting("Sem conexão. O envio será retomado quando a internet voltar.");
    await wait();
  }
  signal.throwIfAborted();
}

async function uploadOneFile(
  file,
  accountSlot,
  driveParentId,
  targetFolderId = null,
  {
    retryFingerprint = "",
    batchFingerprints,
    batchSignal,
    account = { ...driveManager.getAccount(accountSlot) },
  } = {},
) {
  const uploadId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const itemEl = document.createElement("div");
  itemEl.className = "upload-item";
  itemEl.dataset.status = "active";
  itemEl.dataset.activityType = "upload";
  itemEl.dataset.cancellable = "true";
  itemEl.innerHTML = `
    <div class="upload-item-top">
      <div class="upload-item-name" title="${esc(file.name)}"><span class="account-badge">${slotTag(accountSlot)}</span> ${esc(file.name)}</div>
      <button class="upload-cancel" type="button">Cancelar</button>
    </div>
    <div class="upload-item-destination">Destino: ${esc(formatDriveDestination(accountSlot, targetFolderId))}</div>
    <div class="upload-item-bar-wrap"><div class="upload-item-bar" style="width:0%"></div></div>
    <div class="upload-item-status">Preparando Drive...</div>`;
  uploadList.appendChild(itemEl);
  updateActivityCenter();
  const bar = itemEl.querySelector(".upload-item-bar");
  const status = itemEl.querySelector(".upload-item-status");
  const cancelBtn = itemEl.querySelector(".upload-cancel");
  const uploadController = new AbortController();
  const signal = batchSignal
    ? AbortSignal.any([uploadController.signal, batchSignal])
    : uploadController.signal;
  activeUploads.set(uploadId, uploadController);
  let fingerprint = retryFingerprint;
  let releaseBytes;
  cancelBtn.onclick = () => uploadController.abort();
  const checkDestinationAccount = () => {
    signal.throwIfAborted();
    const current = driveManager.getAccount(accountSlot);
    if (
      account?.email !== current?.email ||
      (account?.persistentId && account.persistentId !== current?.persistentId)
    ) {
      throw new Error("A conta de destino mudou. Selecione o destino e envie novamente.");
    }
  };
  const waitForConnection = async (delay) => {
    await waitForUploadConnection(
      signal,
      (message) => {
        itemEl.dataset.status = "paused";
        status.textContent = message;
        updateActivityCenter();
      },
      delay,
    );
    checkDestinationAccount();
    if (itemEl.dataset.status === "paused") {
      itemEl.dataset.status = "active";
      status.textContent = "Retomando envio…";
      updateActivityCenter();
    }
  };

  try {
    await waitForConnection();
    releaseBytes = await reserveTransferBytes(file.size, signal);
    if (!driveParentId) {
      await waitForConnection();
      const folder = getFolder(targetFolderId);
      if (!folder || folder.deletedAt)
        throw new Error("A pasta de destino do upload não está mais disponível.");
      driveParentId = await ensureFolderOnDrive(folder, accountSlot);
    }
    const fileType = getFileType(file);
    const photoPromise = fileType === "image"
      ? getPhotoInsights(file).catch((error) => {
          console.warn("Não foi possível analisar a foto", file.name, error);
          return null;
        })
      : Promise.resolve(null);
    const contentHash = await getOrComputeUploadHash(file, signal);
    signal.throwIfAborted();
    if (!fingerprint) {
      const signature = JSON.stringify([
        "upload",
        accountSlot,
        driveParentId,
        file.name,
        contentHash || crypto.randomUUID(),
      ]);
      const occurrence = batchFingerprints?.get(signature) || 0;
      batchFingerprints?.set(signature, occurrence + 1);
      fingerprint = JSON.stringify([signature, occurrence]);
    }
    const send = async () => {
      const transfer = await reserveTransfer(db, fingerprint, () =>
        driveManager.reserveFileId(accountSlot),
      );
      checkDestinationAccount();
      const existing = transfer.resumed
        ? await driveManager.findUploadedFile(accountSlot, transfer.driveId, file.size)
        : null;
      checkDestinationAccount();
      const metadata =
        existing ||
        (await driveManager.uploadFile(accountSlot, file, driveParentId, {
          fileId: transfer.driveId,
          signal,
          retryDelay: (ms) => waitForConnection(ms * 5),
          onProgress: (loaded, total) => {
            const pct = total ? Math.round((loaded / total) * 100) : 0;
            bar.style.width = `${pct}%`;
            status.textContent = `${pct}% · ${slotTag(accountSlot)}`;
          },
        }));
      return { transfer, metadata };
    };
    let result;
    for (let attempt = 0; ; attempt++) {
      await waitForConnection(attempt ? 2000 * 2 ** (attempt - 1) : 0);
      try {
        result = await send();
        break;
      } catch (error) {
        signal.throwIfAborted();
        if (!isRetryableUploadError(error)) throw error;
        if (navigator.onLine === false) attempt = -1;
        else if (attempt >= 2) throw error;
      }
    }
    signal.throwIfAborted();
    const { transfer, metadata } = result;
    status.textContent = "Finalizando metadados...";
    cancelBtn.disabled = true;
    itemEl.dataset.cancellable = "false";
    const photoAnalysis = await photoPromise;
    const photoInsights = photoAnalysis || {
      capturedAt: "",
      dateSource: "",
      isScreenshot: false,
      albumKey: "",
      albumLabel: "",
    };
    const initialTags = photoInsights.isScreenshot
      ? normalizeTagEntries(["captura-de-tela"])
      : [];
    const imageMetadata = metadata.imageMediaMetadata || {};
    const videoMetadata = metadata.videoMediaMetadata || {};
    const savedFile = doc(db, "vault_files", transfer.catalogId);
    if (!fileById.has(savedFile.id))
      await setDoc(savedFile, {
        name: file.name,
        provider: "google-drive",
        accountSlot,
        driveFileId: metadata.id,
        driveThumbnailLink: metadata.thumbnailLink || "",
        driveWebViewLink: metadata.webViewLink || "",
        driveWebContentLink: metadata.webContentLink || "",
        url: "",
        cloudPublicId: "",
        contentHash,
        size: Number(metadata.size || file.size || 0),
        width: Number(imageMetadata.width || videoMetadata.width || 0) || null,
        height:
          Number(imageMetadata.height || videoMetadata.height || 0) || null,
        fileType,
        mimeType: file.type || metadata.mimeType || "",
        folderId: targetFolderId,
        favorite: false,
        tags: initialTags,
        description: "",
        priority: "normal",
        eventDate: photoInsights.capturedAt || "",
        rating: 0,
        pinned: null,
        takenAt:
          photoInsights.capturedAt ||
          imageMetadata.time ||
          (file.lastModified
            ? new Date(file.lastModified).toISOString()
            : serverTimestamp()),
        photoDateSource: photoInsights.dateSource || "",
        isScreenshot: photoInsights.isScreenshot,
        suggestedAlbumKey: photoInsights.albumKey || "",
        suggestedAlbumLabel: photoInsights.albumLabel || "",
        photoMetadataStatus: fileType === "image" ? "processed" : "",
        dueDate: "",
        customFields: {},
        notes: [],
        createdAt: serverTimestamp(),
      });
    await clearTransfer(db, transfer).catch(console.warn);
    if (metadata.thumbnailLink)
      driveThumbnailCache.set(savedFile.id, metadata.thumbnailLink);
    scheduleLocalIndex(
      {
        id: savedFile.id,
        name: file.name,
        provider: "google-drive",
        accountSlot,
        driveFileId: metadata.id,
        contentHash,
        size: file.size,
        fileType,
        mimeType: file.type,
      },
      file,
    );
    addHistory(`Upload ${slotTag(accountSlot)}: ${file.name}`);
    bar.style.width = "100%";
    status.textContent = "Concluído no Drive";
    status.style.color = "var(--accent)";
    cancelBtn.remove();
    itemEl.classList.add("upload-complete");
    itemEl.dataset.status = "complete";
    scheduleUploadItemRemoval(itemEl);
    return true;
  } catch (error) {
    cancelBtn.remove();
    if (signal.aborted || error?.name === "AbortError") {
      status.textContent = "Cancelado";
      itemEl.dataset.status = "cancelled";
      itemEl.classList.add("upload-complete");
      return false;
    }
    markActivityError(itemEl);
    const message = friendlyDriveError(
      error,
      accountSlot,
      driveManager.getAccount(accountSlot)?.email,
      "enviar o arquivo",
    );
    status.innerHTML = `<span>${esc(message)}</span> <button class="upload-retry" type="button">Tentar novamente</button>`;
    status.style.color = "var(--danger)";
    const retry = (batchSignal) => {
      if (!failedUploadRetries.delete(itemEl)) return;
      itemEl.remove();
      return uploadOneFile(file, accountSlot, driveParentId, targetFolderId, {
        retryFingerprint: fingerprint,
        batchFingerprints,
        batchSignal,
        account,
      });
    };
    failedUploadRetries.set(itemEl, retry);
    status.querySelector(".upload-retry").onclick = () => retry();
    return false;
  } finally {
    releaseBytes?.();
    activeUploads.delete(uploadId);
    updateActivityCenter();
  }
}

// ??? Drag & drop ??????????????????????????????????????????
function isInternalLibraryDrag(event) {
  return [...(event.dataTransfer?.types || [])].some((type) =>
    [
      FILE_DRAG_TYPE,
      FOLDER_DRAG_TYPE,
      "application/x-vault-library-tab",
      "application/x-vault-pin",
      "application/x-vault-hall-block",
    ].includes(type),
  );
}

window.addEventListener("dragover", (e) => {
  if (isInternalLibraryDrag(e)) {
    e.preventDefault();
    return;
  }
  e.preventDefault();
  dropOverlay.classList.add("active");
});
window.addEventListener("dragleave", (e) => {
  if (isInternalLibraryDrag(e)) return;
  if (!e.relatedTarget || !document.body.contains(e.relatedTarget))
    dropOverlay.classList.remove("active");
});
window.addEventListener("drop", (e) => {
  if (isInternalLibraryDrag(e)) {
    e.preventDefault();
    return;
  }
  e.preventDefault();
  dropOverlay.classList.remove("active");
  const dropped = Array.from(e.dataTransfer.files);
  if (dropped.length) handleFiles(dropped);
});

// ??? View toggle ??????????????????????????????????????????
function clearViewModeButtons() {
  Object.values(VIEW_BUTTONS).forEach((id) =>
    $(id)?.classList.remove("active"),
  );
}

function setViewButtonState(mode) {
  clearViewModeButtons();
  const buttonId = VIEW_BUTTONS[mode] || VIEW_BUTTONS.grid;
  $(buttonId)?.classList.add("active");
}

function setViewMode(mode) {
  if (!VIEW_BUTTONS[mode]) return;
  if (mangaReader.classList.contains("active")) closeMangaReader();
  if (navState.section !== "files") openFilesSection({ render: false });
  navState.viewMode = mode;
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  if (libraryTabs.active.selectMode) {
    libraryTabs.active.selectMode = false;
    libraryTabs.active.selectedIds.clear();
    $("viewSelect").classList.remove("active");
    updateBulkBar();
  }
  setViewButtonState(mode);
  renderGrid();
  persistNavigationMemory();
}

function updateViewA11y() {
  [
    "viewGrid",
    "viewList",
    "viewGallery",
    "viewFolders",
    "viewTimeline",
    "viewManga",
    "viewDensity",
    "viewSelect",
  ].forEach((id) => {
    const btn = $(id);
    if (btn)
      btn.setAttribute(
        "aria-pressed",
        btn.classList.contains("active") ? "true" : "false",
      );
  });
}

function setPanelOpen(panel, toggleBtn, open) {
  if (!panel || !toggleBtn) return;
  panel.hidden = !open;
  panel.classList.toggle("active", open);
  toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
}

function togglePanel(panel, toggleBtn, otherPanel, otherToggle) {
  const willOpen = panel.hidden;
  setPanelOpen(panel, toggleBtn, willOpen);
  if (willOpen) setPanelOpen(otherPanel, otherToggle, false);
}

function setActiveFilterChip(filterKey) {
  document.querySelectorAll(".chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.filter === filterKey);
  });
}

function setContentFilter(filterKey) {
  openFilesSection({ render: false });
  navState.contentScope = filterKey;
  setActiveFilterChip(filterKey);
  setPanelOpen(filterPanel, $("filterPanelToggle"), false);
  setPanelOpen(toolsPanel, $("toolsPanelToggle"), false);
  sidebar.classList.remove("mobile-open");
  if (navState.viewMode === "folders" || navState.viewMode === "timeline")
    navState.viewMode = "grid";
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  libraryTabs.active.selectMode = false;
  libraryTabs.active.selectedIds.clear();
  $("viewSelect").classList.remove("active");
  setViewButtonState(navState.viewMode);
  updateBulkBar();
  renderGrid();
  persistNavigationMemory();
}

$("editCurrentFolderAppearance").onclick = () => {
  const folder = getFolder(navState.folderId);
  if (folder) editFolderLayout(folder).catch((e) => showToast(e.message, "error"));
};
function changeArtistView(view) {
  libraryPaneView?.capture();
  const tab = libraryTabs.active;
  if ((tab.artistView === "files") !== (view === "files")) {
    tab.selectedIds.clear();
    tab.selectMode = false;
  }
  tab.artistView = view;
  tab.scrollTop = 0;
  tab.visibleLimit = PAGE_SIZE;
  renderGrid({ preservePanes: true, refreshTabId: tab.id });
  persistNavigationMemory();
}
$("artistLayoutSelect").onchange = (event) => changeArtistView(artistLayout(event.target.value));
$("artistToggleFiles").onclick = () => changeArtistView(libraryTabs.active.artistView === "files" ? "" : "files");

$("viewGrid").onclick = () => setViewMode("grid");
$("viewList").onclick = () => setViewMode("list");
$("viewGallery").onclick = () => setViewMode("gallery");
$("viewFolders").onclick = () => setViewMode("folders");
$("viewTimeline").onclick = () => setViewMode("timeline");
$("viewManga").onclick = () => openMangaReader();
$("dashboardTimelineBtn").onclick = () => {
  openLibraryView({
    folderId: ROOT_ID,
    contentScope: "all",
    viewMode: "grid",
  });
};
$("viewDensity").onclick = () => {
  libraryTabs.active.compact = !libraryTabs.active.compact;
  renderGrid();
  persistNavigationMemory();
};

searchInput.oninput = () => {
  currentSearch = normalizeSearchText(searchInput.value.trim());
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  openFilesSection({ render: false, refreshNavigation: false });
  clearTimeout(searchRenderTimer);
  searchRenderTimer = setTimeout(() => {
    renderFolderList();
    renderGrid();
  }, 180);
};
searchTagsToggle.onclick = (event) => {
  event.stopPropagation();
  const open = searchTagsPanel.hidden;
  searchTagsPanel.hidden = !open;
  searchTagsToggle.setAttribute("aria-expanded", String(open));
  if (open) renderTagSearchOptions();
};
searchTagsPanel.onclick = (event) => event.stopPropagation();
$("clearSearchTags").onclick = clearTagSearch;
document.addEventListener("click", (event) => {
  if (!event.target.closest(".global-search") && !searchTagsPanel.hidden) {
    searchTagsPanel.hidden = true;
    searchTagsToggle.setAttribute("aria-expanded", "false");
  }
});
searchInput.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  searchTagsPanel.hidden = true;
  searchTagsToggle.setAttribute("aria-expanded", "false");
  searchInput.blur();
});
sortSelect.onchange = () => {
  libraryTabs.active.sort = sortSelect.value;
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
  persistNavigationMemory();
};
qualitySelect.onchange = () => {
  thumbQuality = qualitySelect.value;
  localStorage.setItem("vault_thumb_quality", thumbQuality);
  renderGrid();
};
// ??? Filter chips ?????????????????????????????????????????
document.querySelectorAll(".chip").forEach((chip) => {
  chip.onclick = () => {
    setContentFilter(chip.dataset.filter);
  };
});

navHome?.addEventListener("click", openHomeSection);
navFiles?.addEventListener("click", () => openLibraryView());
accountViewSelect?.addEventListener("change", () => {
  closeLightbox();
  closeMangaReader();
  libraryTabs.active.includeLinkedAccounts = false;
  libraryTabs.active.linkedAccountFilter = "all";
  activeAccountView = accountViewSelect.value;
  localStorage.setItem("vault_drive_account_view", activeAccountView);
  libraryPaneView?.capture();
  reconcileLibraryTabs();
  navState.expandedFolders = new Set([ROOT_ID]);
  libraryTabs.active.selectedIds.clear();
  rebuildFolderIndexes();
  rebuildFileIndexes();
  renderAccountControls();
  renderFolderList();
  populateFolderFilter();
  updateStorageUI();
  updateDashboard();
  renderGrid();
});
accountConnectBtn?.addEventListener("click", () => {
  openAccountsModal(accountConnectBtn);
});

function attachRootDrop() {
  const rootItem = folderList.firstElementChild;
  attachFolderDrop(rootItem, null);
}
attachRootDrop();
// ??? Sidebar ??????????????????????????????????????????????
folderList.firstElementChild.onclick = () => {
  navState.viewMode = "grid";
  navState.contentScope = "all";
  setActiveFilterChip("all");
  setViewButtonState("grid");
  dispatchNavigation("root");
};

$("sidebarToggle").onclick = (event) => {
  if (matchMedia("(max-width:760px)").matches) {
    sidebar.classList.remove("mobile-open");
    return;
  }
  const compact = sidebar.classList.toggle("is-compact");
  const button = event.currentTarget;
  button.setAttribute("aria-expanded", String(!compact));
  button.setAttribute("aria-label", compact ? "Expandir navegação" : "Recolher navegação");
  button.dataset.vaultTooltip = button.getAttribute("aria-label");
};
$("sidebarOpenBtn").onclick = () => {
  sidebar.classList.add("mobile-open");
};
$("closePanel").onclick = () => setActivityCenterOpen(false);
activityCenterBtn?.addEventListener("click", () => {
  setActivityCenterOpen(uploadPanel.style.display === "none");
});
$("cancelActivities")?.addEventListener("click", () => {
  uploadBatches.forEach((controller) => controller.abort());
  activeUploads.forEach((controller) => controller.abort());
});
retryUploadsBtn.addEventListener("click", async () => {
  retryUploadsBtn.disabled = true;
  try {
    await runUploadBatch(
      [...failedUploadRetries.values()],
      (retry, signal) => retry(signal),
      UPLOAD_CONCURRENCY,
    );
  } finally {
    retryUploadsBtn.disabled = false;
  }
});
$("clearActivities")?.addEventListener("click", () => {
  uploadList
    .querySelectorAll(
      '.upload-item[data-status="complete"], .upload-item[data-status="cancelled"]',
    )
    .forEach((item) => item.remove());
  updateActivityCenter();
});
$("btnCheckFiles").onclick = verifyFiles;
$("bulkEditBtn").onclick = bulkEditSelected;
$("btnEmptyTrash").onclick = () => applyTrashBatch(false);
$("btnRestoreTrash").onclick = () => applyTrashBatch(true);
$("exportJsonBtn").onclick = () => exportData("json");
$("exportCsvBtn").onclick = () => exportData("csv");
$("btnSlideshow").onclick = startSlideshow;
$("closeInfoModal").onclick = () => infoModal.classList.remove("active");
$("createTagBtn").onclick = addTagFromInput;
$("saveTags").onclick = () =>
  closeTagPicker(normalizeTagEntries(tagEditorSelected));
$("cancelTagModal").onclick = () => closeTagPicker(null);
$("closeTagModal").onclick = () => closeTagPicker(null);
tagModal.onclick = (event) => {
  if (event.target === tagModal) closeTagPicker(null);
};
tagNameInput.oninput = () => {
  setTagEditorError("");
  renderTagEditor();
};
tagNameInput.onkeydown = (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addTagFromInput();
  }
};
tagColorPicker.oninput = () => {
  tagEditorColor = tagColorPicker.value.toLowerCase();
  renderTagEditor();
};
tagHexInput.oninput = () => {
  const digits = tagHexInput.value
    .replace(/^#/, "")
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 6)
    .toUpperCase();
  const draft = `#${digits}`;
  tagHexInput.value = draft;
  if (isTagColor(draft)) {
    tagEditorColor = draft.toLowerCase();
    renderTagEditor();
  } else {
    tagHexInput.setCustomValidity("Informe seis dígitos hexadecimais.");
    tagHexInput.setAttribute("aria-invalid", "true");
    $("createTagBtn").disabled = true;
  }
};
tagHexInput.onblur = () => renderTagEditor();
$("tagManagerBtn").onclick = openTagManager;
$("closeTagManager").onclick = closeTagManager;
$("closeTagManagerFooter").onclick = closeTagManager;
tagManagerModal.onclick = (event) => {
  if (event.target === tagManagerModal) closeTagManager();
};
tagManagerModal.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeTagManager();
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    saveManagedTag();
  }
});
tagManagerSearch.oninput = renderTagManagerList;
tagManagerSort.onchange = renderTagManagerList;
tagManagerNameInput.oninput = () => {
  setTagManagerError("");
  syncManagedTagPreview();
};
tagManagerColorPicker.oninput = () => {
  tagManagerDraftColor = tagManagerColorPicker.value.toLowerCase();
  tagManagerHexInput.value = tagManagerDraftColor.toUpperCase();
  tagManagerHexInput.setCustomValidity("");
  tagManagerHexInput.removeAttribute("aria-invalid");
  setTagManagerError("");
  syncManagedTagPreview();
};
tagManagerHexInput.oninput = () => {
  const digits = tagManagerHexInput.value
    .replace(/^#/, "")
    .replace(/[^0-9a-f]/gi, "")
    .slice(0, 6)
    .toUpperCase();
  const draft = `#${digits}`;
  tagManagerHexInput.value = draft;
  if (isTagColor(draft)) {
    tagManagerDraftColor = draft.toLowerCase();
    tagManagerColorPicker.value = tagManagerDraftColor;
    tagManagerHexInput.setCustomValidity("");
    tagManagerHexInput.removeAttribute("aria-invalid");
    setTagManagerError("");
    syncManagedTagPreview();
  } else {
    tagManagerHexInput.setCustomValidity("Informe seis dígitos hexadecimais.");
    tagManagerHexInput.setAttribute("aria-invalid", "true");
    $("saveManagedTag").disabled = true;
  }
};
tagManagerHexInput.onblur = () => {
  tagManagerHexInput.value = tagManagerDraftColor.toUpperCase();
  tagManagerHexInput.setCustomValidity("");
  tagManagerHexInput.removeAttribute("aria-invalid");
  syncManagedTagPreview();
};
$("saveManagedTag").onclick = () => {
  saveManagedTag().catch((error) => {
    setTagManagerBusy(false);
    setTagManagerError(error.message);
  });
};
$("mergeManagedTag").onclick = () => {
  mergeManagedTag().catch((error) => {
    setTagManagerBusy(false);
    setTagManagerError(error.message);
  });
};
$("deleteManagedTag").onclick = () => {
  deleteManagedTag().catch((error) => {
    setTagManagerBusy(false);
    setTagManagerError(error.message);
  });
};
$("cancelDescription").onclick = closeDescriptionModal;
$("saveDescription").onclick = saveFileDescription;
descriptionModal.onclick = (e) => {
  if (e.target === descriptionModal) closeDescriptionModal();
};
descriptionInput.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") saveFileDescription();
};
filesWorkspace.addEventListener("click", (event) => {
  if (event.target.closest("[data-library-create]")) openFolderCreateDialog(navState.folderId);
});
$("filterPanelToggle").onclick = () =>
  togglePanel(
    filterPanel,
    $("filterPanelToggle"),
    toolsPanel,
    $("toolsPanelToggle"),
  );
function selectSettingsCategory(key) {
  for (const button of toolsPanel.querySelectorAll("[data-category]")) {
    const active = button.dataset.category === key;
    document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
    if (active) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
  toolsPanel.querySelector(".settings-content").scrollTop = 0;
}
toolsPanel.addEventListener("click", (event) => {
  const category = event.target.closest("[data-category]");
  if (category) selectSettingsCategory(category.dataset.category);
  if (event.target === toolsPanel ||
      event.target.closest("#activityCenterBtn,.advanced-views button,#btnSlideshow,#privacyHide")) {
    setPanelOpen(toolsPanel, $("toolsPanelToggle"), false);
  }
});
$("toolsPanelToggle").onclick = () =>
  togglePanel(
    toolsPanel,
    $("toolsPanelToggle"),
    filterPanel,
    $("filterPanelToggle"),
  );
$("syncSummaryBtn").onclick = () => {
  setPanelOpen(filterPanel, $("filterPanelToggle"), false);
  selectSettingsCategory("sync");
  setPanelOpen(toolsPanel, $("toolsPanelToggle"), true);
};
$("openDriveConfigBtn").onclick = () => openConfigModal(true);
$("closeFilterPanel").onclick = () =>
  setPanelOpen(filterPanel, $("filterPanelToggle"), false);
$("closeToolsPanel").onclick = () =>
  setPanelOpen(toolsPanel, $("toolsPanelToggle"), false);
advFolderSelect.onchange = () => {
  advancedFilters.folderId = advFolderSelect.value;
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
};
advPrioritySelect.onchange = () => {
  advancedFilters.priority = advPrioritySelect.value;
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
};
advDateFrom.onchange = () => {
  advancedFilters.dateFrom = advDateFrom.value;
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
};
advDateTo.onchange = () => {
  advancedFilters.dateTo = advDateTo.value;
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
};
$("clearAdvancedBtn").onclick = () => {
  advancedFilters = { folderId: "", priority: "", dateFrom: "", dateTo: "" };
  advFolderSelect.value = "";
  advPrioritySelect.value = "";
  advDateFrom.value = "";
  advDateTo.value = "";
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
};
$("importUrlBtn").onclick = importFromUrl;
$("importJsonBtn").onclick = () => backupInput.click();
$("indexSearchBtn").onclick = indexSearchLibrary;
$("clearSearchIndexBtn").onclick = () => {
  clearLocalSearchIndex().catch((error) =>
    showToast("Erro ao limpar indice: " + error.message, "error"),
  );
};
$("analyzePhotosBtn").onclick = () => {
  analyzeExistingPhotos().catch((error) =>
    showToast("Erro ao analisar fotos: " + error.message, "error"),
  );
};
$("migrateCloudinaryBtn").onclick = () => {
  migrateLegacyFilesToDrive().catch((error) =>
    showToast(error.message, "error"),
  );
};
backupInput.onchange = (e) => {
  const file = e.target.files?.[0];
  if (file) importBackupJson(file);
  backupInput.value = "";
};

async function migrateLegacyFilesToDrive() {
  if (!db || !driveManager)
    throw new Error("Configure o Google Drive primeiro");
  const accountSlot = await chooseAccountSlot(
    "Migrar arquivos antigos para qual conta?",
  );
  if (!driveManager.isConnected(accountSlot))
    throw new Error(
      `${slotTag(accountSlot)} não está disponível. Reconecte ${driveManager.getAccount(accountSlot)?.email || "a conta"} antes da migração.`,
    );
  const legacyFiles = files.filter(
    (file) => !file.deletedAt && !isGoogleDriveRecord(file) && file.url,
  );
  if (!legacyFiles.length) {
    showToast("Não há arquivos antigos para migrar");
    return;
  }
  const confirmed = await openConfirmDialog({
    title: "Migrar Cloudinary para Drive",
    message: `Origem: Cloudinary (${legacyFiles.length} arquivo(s)). Destino: ${formatDriveDestination(accountSlot)}. Os arquivos antigos não serão apagados automaticamente.`,
    confirmText: "Migrar",
  });
  if (!confirmed) return;
  migrationLiveRegion.textContent = `Migração iniciada: ${legacyFiles.length} arquivos para ${accountFullLabel(accountSlot)}.`;
  let migrated = 0;
  let failed = 0;
  await runLimitedQueue(
    legacyFiles,
    async (record) => {
      try {
        await migrateLegacyFile(record, accountSlot);
        migrated += 1;
        migrationLiveRegion.textContent = `Migração: ${migrated + failed} de ${legacyFiles.length} processados.`;
      } catch (error) {
        failed += 1;
        migrationLiveRegion.textContent = `Migração: ${migrated + failed} de ${legacyFiles.length} processados, ${failed} com erro.`;
        console.error(`Falha ao migrar ${record.name}`, error);
      }
    },
    2,
  );
  addHistory(
    `Migracao para ${slotTag(accountSlot)}: ${migrated} concluido(s), ${failed} falha(s)`,
  );
  showToast(
    `${migrated} migrado(s) para ${slotTag(accountSlot)}${failed ? ` · ${failed} falha(s)` : ""}`,
    failed ? "error" : "success",
  );
  migrationLiveRegion.textContent = `Migração concluída. ${migrated} enviados e ${failed} com erro.`;
  updateActivityCenter();
}

async function migrateLegacyFile(record, accountSlot) {
  const itemEl = document.createElement("div");
  itemEl.className = "upload-item";
  itemEl.dataset.status = "active";
  itemEl.dataset.activityType = "migration";
  itemEl.innerHTML = `
    <div class="upload-item-top"><div class="upload-item-name"><span class="account-badge">${slotTag(accountSlot)}</span> ${esc(record.name)}</div></div>
    <div class="upload-item-destination">Cloudinary → ${esc(formatDriveDestination(accountSlot, record.folderId || null))}</div>
    <div class="upload-item-bar-wrap"><div class="upload-item-bar" style="width:0%"></div></div>
    <div class="upload-item-status">Baixando do Cloudinary...</div>`;
  uploadList.appendChild(itemEl);
  updateActivityCenter();
  const bar = itemEl.querySelector(".upload-item-bar");
  const status = itemEl.querySelector(".upload-item-status");
  try {
    const blob = await fetchStoredBlob(record);
    const source = new File([blob], record.name || "arquivo", {
      type: record.mimeType || blob.type || "application/octet-stream",
    });
    const folder = record.folderId ? getFolder(record.folderId) : null;
    const driveParentId = folder
      ? await ensureFolderOnDrive(folder, accountSlot)
      : await driveManager.ensureRootFolder(accountSlot);
    const metadata = await driveManager.uploadFile(
      accountSlot,
      source,
      driveParentId,
      {
        onProgress: (loaded, total) => {
          const pct = total ? Math.round((loaded / total) * 100) : 0;
          bar.style.width = `${pct}%`;
          status.textContent = `Enviando ao Drive · ${pct}%`;
        },
      },
    );
    await updateDoc(doc(db, "vault_files", record.id), {
      provider: "google-drive",
      accountSlot,
      driveFileId: metadata.id,
      driveThumbnailLink: metadata.thumbnailLink || "",
      driveWebViewLink: metadata.webViewLink || "",
      driveWebContentLink: metadata.webContentLink || "",
      legacyUrl: record.url || "",
      legacyCloudPublicId: record.cloudPublicId || "",
      url: "",
      cloudPublicId: "",
      migratedAt: serverTimestamp(),
    });
    if (metadata.thumbnailLink)
      driveThumbnailCache.set(record.id, metadata.thumbnailLink);
    status.textContent = "Migrado para o Drive";
    itemEl.classList.add("upload-complete");
    itemEl.dataset.status = "complete";
    scheduleUploadItemRemoval(itemEl, 1600);
  } catch (error) {
    markActivityError(itemEl);
    status.innerHTML = `${esc(friendlyDriveError(error, accountSlot, driveManager.getAccount(accountSlot)?.email, "migrar este arquivo"))} <button class="upload-retry" type="button">Tentar novamente</button>`;
    status.querySelector(".upload-retry").onclick = async () => {
      itemEl.remove();
      try {
        await migrateLegacyFile(record, accountSlot);
      } catch (retryError) {
        console.error(retryError);
      }
      updateActivityCenter();
    };
    updateActivityCenter();
    throw error;
  }
}

async function importFromUrl() {
  if (!db) {
    showToast("Configure as credenciais primeiro", "error");
    return;
  }
  const values = await openFieldsDialog({
    title: "Importar URL",
    confirmText: "Importar",
    fields: [
      { name: "url", label: "URL do arquivo", placeholder: "https://..." },
      { name: "name", label: "Nome para salvar", placeholder: "arquivo-url" },
    ],
  });
  if (!values?.url) return;
  const url = values.url.trim();
  const name = (
    values.name ||
    url.split("/").pop()?.split("?")[0] ||
    "arquivo-url"
  ).trim();
  if (!name) return;
  try {
    showToast("Baixando a URL para enviar ao Drive...");
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`A URL respondeu com erro ${response.status}`);
    const blob = await response.blob();
    const source = new File([blob], name, {
      type: blob.type || "application/octet-stream",
    });
    const destination = await resolveUploadDestination(source.size);
    const confirmed = await openConfirmDialog({
      title: "Confirmar destino",
      message: `“${name}” será enviado para ${destination.label}.`,
      confirmText: "Enviar",
    });
    if (!confirmed) return;
    const uploaded = await uploadOneFile(
      source,
      destination.accountSlot,
      destination.driveParentId,
      destination.folderId,
    );
    if (uploaded)
      addHistory(
        `URL importada para ${destination.accountSlot.toUpperCase()}: ${name}`,
      );
  } catch (e) {
    showToast("Erro: " + e.message, "error");
  }
}

async function importBackupJson(file) {
  if (!db) {
    showToast("Configure as credenciais primeiro", "error");
    return;
  }
  let backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    showToast("JSON invalido", "error");
    return;
  }
  try {
    if (!Array.isArray(backup.records) && Array.isArray(backup.files))
      backup.files = backup.files
        .filter((r) => r && typeof r === "object")
        .map((r) => (r.privateVault ? r : { ...r, ...normalizeBackupFile(r) }));
    backup = migrateBackup(backup);
  } catch (error) {
    showToast(error.message, "error");
    return;
  }
  const foldersToImport = Array.isArray(backup.folders) ? backup.folders : [];
  if (backup.version === 3 && Array.isArray(backup.records)) {
    const validCollections = [
      "vault_files",
      "vault_folders",
      "vault_boards",
      "vault_board_items",
      "vault_board_edges",
      "vault_scope_settings",
      "vault_account_identity",
    ];
    const rows = backup.records.filter(
      (r) =>
        validCollections.includes(r?.collection) &&
        typeof r.id === "string" &&
        r.data &&
        typeof r.data === "object",
    );
    const confirmed = await openConfirmDialog({
      title: "Restaurar backup completo",
      message:
        rows.length +
        " registros, incluindo murais. Itens com o mesmo ID serão substituídos; exclusões registradas no backup também serão restauradas. Os originais no Drive não serão alterados.",
      confirmText: "Restaurar",
      danger: true,
    });
    if (!confirmed) return;
    try {
      await restoreCatalogRecords(db, rows);
      if (
        backup.activeScope === "all" ||
        isDriveAccountSlot(backup.activeScope)
      ) {
        activeAccountView = backup.activeScope;
        localStorage.setItem("vault_drive_account_view", activeAccountView);
        renderAccountControls();
        rebuildFileIndexes();
        renderFolderList();
        renderGrid();
        updateDashboard();
      }
      showToast(
        "Backup restaurado neste navegador. Conecte as contas para sincronizar.",
        "success",
      );
    } catch (error) {
      showToast("Restauração interrompida: " + error.message, "error");
    }
    return;
  }
  const filesToImport = Array.isArray(backup.files) ? backup.files : [];
  if (!foldersToImport.length && !filesToImport.length) {
    showToast("Backup sem pastas ou arquivos", "error");
    return;
  }
  const confirmed = await openConfirmDialog({
    title: "Restaurar backup",
    message: `Restaurar ${foldersToImport.length} pasta(s) e ${filesToImport.length} arquivo(s)? Registros com o mesmo ID serao atualizados.`,
    confirmText: "Restaurar",
  });
  if (!confirmed) return;

  try {
    for (const folder of foldersToImport) {
      if (!folder.id) continue;
      await setDoc(
        doc(db, "vault_folders", folder.id),
        {
          name: folder.name || "Pasta",
          parentId: folder.parentId || null,
          coverFileId: folder.coverFileId || null,
          tags: normalizeTagEntries(folder.tags),
          accountSlot: folder.accountSlot || "",
          driveFolderId: folder.driveFolderId || "",
          createdAt: folder.createdAt || serverTimestamp(),
        },
        { merge: true },
      );
    }

    for (const fileRecord of filesToImport) {
      if (!fileRecord.id || (!fileRecord.url && !fileRecord.driveFileId))
        continue;
      await setDoc(
        doc(db, "vault_files", fileRecord.id),
        normalizeBackupFile(fileRecord),
        { merge: true },
      );
    }

    addHistory(
      `Backup restaurado: ${foldersToImport.length} pasta(s), ${filesToImport.length} arquivo(s)`,
    );
    showToast("Backup restaurado", "success");
  } catch (e) {
    showToast("Erro ao restaurar: " + e.message, "error");
  }
}

function normalizeBackupFile(fileRecord) {
  return {
    name: fileRecord.name || "Arquivo",
    url: fileRecord.url || "",
    cloudPublicId: fileRecord.cloudPublicId || "",
    provider:
      fileRecord.provider ||
      (fileRecord.driveFileId
        ? "google-drive"
        : fileRecord.cloudPublicId
          ? "cloudinary"
          : "url"),
    accountSlot: fileRecord.accountSlot || "",
    driveFileId: fileRecord.driveFileId || "",
    driveWebViewLink: fileRecord.driveWebViewLink || "",
    driveWebContentLink: fileRecord.driveWebContentLink || "",
    driveThumbnailLink: fileRecord.driveThumbnailLink || "",
    legacyUrl: fileRecord.legacyUrl || "",
    legacyCloudPublicId: fileRecord.legacyCloudPublicId || "",
    contentHash: fileRecord.contentHash || "",
    size: Number(fileRecord.size || 0),
    width: fileRecord.width || null,
    height: fileRecord.height || null,
    fileType:
      fileRecord.fileType ||
      guessFileTypeFromUrl(fileRecord.url || fileRecord.name || ""),
    mimeType: fileRecord.mimeType || "",
    folderId: fileRecord.folderId || null,
    favorite: !!fileRecord.favorite,
    tags: normalizeTagEntries(fileRecord.tags),
    description: fileRecord.description || "",
    priority: ["normal", "important", "critical"].includes(fileRecord.priority)
      ? fileRecord.priority
      : "normal",
    eventDate: fileRecord.eventDate || "",
    photoDateSource: fileRecord.photoDateSource || "",
    isScreenshot: !!fileRecord.isScreenshot,
    suggestedAlbumKey: fileRecord.suggestedAlbumKey || "",
    suggestedAlbumLabel: fileRecord.suggestedAlbumLabel || "",
    photoMetadataStatus: fileRecord.photoMetadataStatus || "",
    dueDate: fileRecord.dueDate || "",
    customFields: fileRecord.customFields || {},
    notes: normalizeNotes(fileRecord.notes),
    deletedAt: fileRecord.deletedAt || null,
    missing: !!fileRecord.missing,
    conflictReason: fileRecord.conflictReason || "",
    checkedAt: fileRecord.checkedAt || null,
    createdAt: fileRecord.createdAt || serverTimestamp(),
  };
}

function guessFileTypeFromUrl(url) {
  const ext = (url.split("?")[0].split(".").pop() || "").toLowerCase();
  if (["jpg", "jpeg", "png", "gif", "webp", "avif"].includes(ext))
    return "image";
  if (["mp4", "webm", "mov", "m4v"].includes(ext)) return "video";
  return "document";
}

async function verifyFiles() {
  const liveFiles = files.filter(
    (f) =>
      !f.deletedAt &&
      matchesAccountView(f) &&
      (f.url || isGoogleDriveRecord(f)),
  );
  if (!liveFiles.length) {
    showToast("Nenhum arquivo para verificar");
    return;
  }
  await runFileVerification(
    liveFiles,
    activeAccountView === "all"
      ? "Todas as contas"
      : accountFullLabel(activeAccountView),
  );
}

async function verifyDriveRecordsForSlot(slot) {
  const records = files.filter(
    (file) =>
      !file.deletedAt &&
      isGoogleDriveRecord(file) &&
      recordAccountSlot(file) === slot,
  );
  if (!records.length) return { missing: 0, skipped: 0, checked: 0 };
  return runFileVerification(records, accountFullLabel(slot), { quiet: true });
}

async function runFileVerification(records, label, { quiet = false } = {}) {
  const itemEl = document.createElement("div");
  itemEl.className = "upload-item";
  itemEl.dataset.status = "active";
  itemEl.dataset.activityType = "verification";
  itemEl.innerHTML = `<div class="upload-item-top"><div class="upload-item-name">Verificando ${esc(label)}</div></div><div class="upload-item-bar-wrap"><div class="upload-item-bar" style="width:0%"></div></div><div class="upload-item-status">0 de ${records.length}</div>`;
  uploadList.appendChild(itemEl);
  updateActivityCenter();
  const bar = itemEl.querySelector(".upload-item-bar");
  const status = itemEl.querySelector(".upload-item-status");
  let missing = 0;
  let skipped = 0;
  let checked = 0;
  for (const file of records) {
    const result = await inspectFileAvailability(file);
    if (result.status === "skipped") {
      skipped += 1;
    } else {
      checked += 1;
      const isMissing = result.status === "missing";
      if (isMissing) missing += 1;
      try {
        await updateDoc(doc(db, "vault_files", file.id), {
          missing: isMissing,
          conflictReason: isMissing
            ? result.reason || "removed_from_provider"
            : "",
          checkedAt: serverTimestamp(),
        });
      } catch {}
    }
    const processed = checked + skipped;
    const pct = records.length
      ? Math.round((processed / records.length) * 100)
      : 100;
    bar.style.width = `${pct}%`;
    status.textContent = `${processed} de ${records.length} · ${missing} conflito(s)${skipped ? ` · ${skipped} ignorado(s)` : ""}`;
  }
  if (missing || skipped) {
    markActivityError(itemEl);
    status.innerHTML = `${missing} conflito(s) e ${skipped} não verificado(s). <button class="upload-retry" type="button">Tentar novamente</button>`;
    status.querySelector(".upload-retry").onclick = () => {
      itemEl.remove();
      runFileVerification(records, label, { quiet });
    };
  } else {
    itemEl.dataset.status = "complete";
    itemEl.classList.add("upload-complete");
    status.textContent = `${checked} arquivo(s) disponíveis`;
  }
  updateActivityCenter();
  renderAccountCenter();
  if (!quiet)
    showToast(
      missing
        ? `${missing} conflito(s) encontrado(s)`
        : skipped
          ? `${skipped} arquivo(s) aguardam reconexão`
          : "Todos os arquivos verificados",
      missing || skipped ? "error" : "success",
    );
  return { missing, skipped, checked };
}

async function inspectFileAvailability(file) {
  if (isGoogleDriveRecord(file)) {
    const slot = recordAccountSlot(file);
    if (!driveManager?.isConnected(slot))
      return { status: "skipped", reason: "account_disconnected" };
    try {
      const metadata = await driveManager.getMetadata(
        slot,
        file.driveFileId,
        "id,trashed",
      );
      return metadata.trashed
        ? { status: "missing", reason: "trashed_in_drive" }
        : { status: "available" };
    } catch (error) {
      if (!driveManager.isConnected(slot)) {
        const runtime = accountRuntime(slot);
        runtime.state = "attention";
        runtime.message = friendlyDriveError(
          error,
          slot,
          driveManager.getAccount(slot)?.email,
          "verificar os arquivos",
        );
        return { status: "skipped", reason: "account_session_expired" };
      }
      return /404|not found|File not found/i.test(String(error.message))
        ? { status: "missing", reason: "removed_from_drive" }
        : { status: "skipped", reason: "verification_unavailable" };
    }
  }
  if (file.fileType === "image") {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ status: "available" });
      img.onerror = () =>
        resolve({ status: "missing", reason: "source_unavailable" });
      img.src = file.url;
    });
  }
  if (file.fileType === "video") {
    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => resolve({ status: "available" });
      video.onerror = () =>
        resolve({ status: "missing", reason: "source_unavailable" });
      video.src = file.url;
    });
  }
  return fetch(file.url, { method: "HEAD", mode: "no-cors" })
    .then(() => ({ status: "available" }))
    .catch(() => ({ status: "missing", reason: "source_unavailable" }));
}

// ??? Storage UI ???????????????????????????????????????????
function updateStorageUI() {
  const visibleAccounts = (driveManager?.getAccounts() || []).filter(
    (account) =>
      activeAccountView === "all" || account.slot === activeAccountView,
  );
  const quotaAccounts = visibleAccounts.filter(
    (account) => account.quota?.limit,
  );
  const hasQuota =
    quotaAccounts.length > 0 &&
    (activeAccountView !== "all" ||
      quotaAccounts.length ===
        visibleAccounts.filter((account) => account.email).length);
  const acervoTotal = files
    .filter((f) => !f.deletedAt && matchesAccountView(f))
    .reduce((s, f) => s + (f.size || 0), 0);
  const total = hasQuota
    ? quotaAccounts.reduce(
        (sum, account) => sum + Number(account.quota.usage || 0),
        0,
      )
    : acervoTotal;
  const MAX = hasQuota
    ? quotaAccounts.reduce(
        (sum, account) => sum + Number(account.quota.limit || 0),
        0,
      )
    : (activeAccountView === "all" ? 60 : 15) * 1024 * 1024 * 1024;
  const pct = Math.min((total / MAX) * 100, 100);
  storageBar.style.width = pct.toFixed(2) + "%";
  storageText.textContent = hasQuota
    ? `${fmtSize(total)} de ${fmtSize(MAX)} no Google${activeAccountView === "all" ? "" : ` · ${slotTag(activeAccountView)}`}`
    : `${fmtSize(acervoTotal)} no acervo${activeAccountView === "all" ? ` de ${visibleAccounts.length} ${visibleAccounts.length === 1 ? "conta" : "contas"}` : ` · ${slotTag(activeAccountView)}`}`;
}

function scheduleDashboardUpdate() {
  if (navState.section !== "home") return;
  clearTimeout(dashboardRenderTimer);
  dashboardRenderTimer = setTimeout(() => {
    if (dashboardRenderFrame) return;
    dashboardRenderFrame = requestAnimationFrame(() => {
      dashboardRenderFrame = 0;
      if (navState.section === "home") updateDashboard();
    });
  }, 90);
}

function updateDashboard() {
  if (navState.section !== "home") return;
  const active = files.filter((f) => !f.deletedAt && matchesAccountView(f));
  const needsSetup = files.every((file) => file.deletedAt);
  $("homeSetup").hidden = !needsSetup;
  $("homeOverview").hidden = false;
  $("dashboardTimelineBtn").hidden = false;
  const hasDrive = !!driveManager
    ?.getAccounts()
    .some((account) => account.connected);
  $("setupDriveBtn").classList.toggle("is-complete", hasDrive);
  $("setupDriveHint").textContent = hasDrive
    ? "Conta conectada. Você já pode adicionar arquivos."
    : "Escolha a conta que guardará seus arquivos.";
  $("dashTotal").textContent = active.length;
  $("dashImages").textContent = active.filter(
    (f) => f.fileType === "image",
  ).length;
  $("dashVideos").textContent = active.filter(
    (f) => f.fileType === "video",
  ).length;
  $("dashDocs").textContent = active.filter(
    (f) => f.fileType === "document",
  ).length;
  const used = active.reduce((total, file) => total + (file.size || 0), 0);
  $("dashStorageSummary").textContent = fmtSize(used);
  renderHallAccounts();
  hallUI?.render();
}

function renderHallAccounts() {
  const container = $("hallAccounts");
  if (!container) return;
  const accounts = (
    driveManager?.getAccounts() ||
    currentConfig?.driveAccounts ||
    []
  ).filter((a) => activeAccountView === "all" || a.slot === activeAccountView);
  container.innerHTML = accounts.length
    ? accounts
        .map((account) => {
          const quota = quotaSummary(account.quota);
          const connected = !!account.connected;
          return `<article class="hall-account"><div class="hall-account-heading"><span class="hall-account-slot">${esc(accountIdentities[account.slot]?.initials || slotTag(account.slot))}</span><div><h3>${esc(accountIdentities[account.slot]?.name || account.friendlyName || account.email || slotTag(account.slot))}</h3>${account.email && account.friendlyName ? `<p>${esc(account.email)}</p>` : ""}</div><span class="hall-account-status${connected ? " is-connected" : ""}">${connected ? "Conectada" : "Precisa de atenção"}</span></div><div class="hall-account-quota"><span>Armazenamento Google</span><strong>${esc(quota.text)}</strong></div><div class="account-quota-bar" aria-hidden="true"><span style="--quota-pct:${quota.pct.toFixed(1)}%"></span></div></article>`;
        })
        .join("")
    : '<div class="hall-no-accounts"><strong>Nenhuma conta conectada.</strong><p>Conecte uma Conta Google para acompanhar o espaço disponível.</p></div>';
  void refreshHallSyncStatus();
  privateVaultUI
    ?.configured()
    .then((configured) => {
      $("hallPrivateStatus").textContent = configured
        ? "Trancado"
        : "Crie sua senha";
    })
    .catch(() => {
      $("hallPrivateStatus").textContent = "Verificar configuração";
    });
}

async function scrubPrivateTraces(rows) {
  rows = rows.filter(
    (row) =>
      !scrubbedPrivateRevisions.has(
        `${row.collection}/${row.id}/${row.revision}`,
      ),
  );
  if (!rows.length) return;
  const ids = new Set(
    rows.filter((row) => row.collection === "vault_files").map((row) => row.id),
  );
  ids.forEach((id) => localTextSearch.block(id));
  shelfCoverPreviews.forgetFiles(ids);
  if (ids.size) {
    mangaTranslator?.dispose();
    mangaTranslator = null;
    await clearMangaTranslations(null, ids);
  }
  await Promise.all([...ids].map((id) => localTextSearch.remove(id)));
  await removeThumbnails([...ids]).catch(() => {});
  recentlyViewed = recentlyViewed.filter((entry) => !ids.has(entry.id));
  persistRecentlyViewed();
  // The general activity log may contain names of these files or their folders.
  localStorage.removeItem("vault_history_v1");
  for (const id of ids) {
    driveThumbnailCache.delete(id);
    driveThumbnailSavedAt.delete(id);
    if (driveObjectUrls.has(id)) URL.revokeObjectURL(driveObjectUrls.get(id));
    driveObjectUrls.delete(id);
  }
  localStorage.setItem(
    DRIVE_THUMBNAIL_CACHE_KEY,
    JSON.stringify(
      readPersistedDriveThumbnails().filter((entry) => !ids.has(entry.id)),
    ),
  );
  closeLightbox();
  lightboxFiles = [];
  closeMangaReader();
  forgetImageReading(ids, rows.filter((row) => row.collection === "vault_folders").map((row) => row.id));
  closeFolderCoverPicker();
  infoModal.classList.remove("active");
  infoModalBody.replaceChildren();
  rows.forEach((row) =>
    scrubbedPrivateRevisions.add(`${row.collection}/${row.id}/${row.revision}`),
  );
}

$("setupDriveBtn").onclick = () => {
  if (persistentAuthApiUrl || googleClientId)
    openAccountsModal($("setupDriveBtn"));
  else openConfigModal(true);
};
$("setupUploadBtn").onclick = requestUpload;
$("setupFolderBtn").onclick = () => openFolderCreateDialog(ROOT_ID);

function persistRecentlyViewed() {
  try {
    localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(recentlyViewed));
  } catch {
    // O histórico recente é opcional e não bloqueia o visualizador.
  }
}

function rememberRecentlyViewed(file) {
  if (!file?.id || file.deletedAt) return;
  if (db)
    void updateDoc(doc(db, "vault_files", file.id), {
      lastViewedAt: serverTimestamp(),
      viewCount: (fileById.get(file.id)?.viewCount || 0) + 1,
    }).catch((error) => showToast(error.message, "error"));
  recentlyViewed = [
    { id: file.id, viewedAt: Date.now() },
    ...recentlyViewed.filter((entry) => entry.id !== file.id),
  ].slice(0, 20);
  persistRecentlyViewed();
}

function historyItems() {
  try {
    return JSON.parse(localStorage.getItem("vault_history_v1")) || [];
  } catch {
    return [];
  }
}

function addHistory(text) {
  const items = [
    { text, at: new Date().toLocaleString() },
    ...historyItems(),
  ].slice(0, 12);
  localStorage.setItem("vault_history_v1", JSON.stringify(items));
  renderHistory();
}

function renderHistory() {
  const el = $("dashHistory");
  if (!el) return;
  const items = historyItems().slice(0, 3);
  el.innerHTML = items.length
    ? items
        .map((item) => `<span title="${esc(item.at)}">${esc(item.text)}</span>`)
        .join("")
    : "Sem histórico";
}

// ??? Helpers ??????????????????????????????????????????????
function fmtSize(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 ** 3) return (bytes / 1024 ** 2).toFixed(1) + " MB";
  return (bytes / 1024 ** 3).toFixed(2) + " GB";
}
function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function cleanTagName(value) {
  return String(value || "")
    .replace(/[,;]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);
}

function tagKey(value) {
  return normalizeSearchText(
    typeof value === "object" && value ? value.name : value,
  );
}

function isTagColor(value) {
  return /^#[0-9a-f]{6}$/i.test(String(value || ""));
}

function defaultTagColor(name) {
  const key = tagKey(name);
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  const hue = hash % 360;
  const saturation = 58 + (hash % 15);
  const lightness = 42 + ((hash >>> 8) % 12);
  return hslToHex(hue, saturation, lightness);
}

function hslToHex(hue, saturation, lightness) {
  const s = saturation / 100;
  const l = lightness / 100;
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const segment = (((hue % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((segment % 2) - 1));
  const [r1, g1, b1] =
    segment < 1
      ? [chroma, x, 0]
      : segment < 2
        ? [x, chroma, 0]
        : segment < 3
          ? [0, chroma, x]
          : segment < 4
            ? [0, x, chroma]
            : segment < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const offset = l - chroma / 2;
  return `#${[r1, g1, b1]
    .map((channel) =>
      Math.round((channel + offset) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function normalizeTagEntries(value) {
  const source = Array.isArray(value)
    ? value
    : String(value || "")
        .split(/[,;]/)
        .filter(Boolean);
  const result = [];
  const seen = new Set();
  source.forEach((item) => {
    const name = cleanTagName(
      typeof item === "object" && item ? item.name : item,
    );
    const key = tagKey(name);
    if (!name || !key || seen.has(key)) return;
    seen.add(key);
    result.push({
      name,
      color:
        typeof item === "object" && item && isTagColor(item.color)
          ? String(item.color).toLowerCase()
          : defaultTagColor(name),
      key,
    });
  });
  return result.slice(0, 12);
}

function normalizeTags(value) {
  return normalizeTagEntries(value).map((tag) => tag.name);
}

function mergeTagEntries(...values) {
  const merged = [];
  const seen = new Set();
  values.flatMap(normalizeTagEntries).forEach((tag) => {
    if (seen.has(tag.key)) return;
    seen.add(tag.key);
    merged.push(tag);
  });
  return merged.slice(0, 12);
}

function getTagCatalog({ includeTrash = false } = {}) {
  const catalog = new Map();
  const addRecord = (record, kind) => {
    const explicitColors = new Set(
      (Array.isArray(record.tags) ? record.tags : [])
        .filter(
          (tag) => tag && typeof tag === "object" && isTagColor(tag.color),
        )
        .map((tag) => tagKey(tag.name)),
    );
    const seen = new Set();
    normalizeTagEntries(record.tags).forEach((tag) => {
      if (seen.has(tag.key)) return;
      seen.add(tag.key);
      const current = catalog.get(tag.key);
      const explicit = explicitColors.has(tag.key);
      if (!current) {
        catalog.set(tag.key, {
          ...tag,
          count: 1,
          fileCount: kind === "file" ? 1 : 0,
          folderCount: kind === "folder" ? 1 : 0,
          explicit,
        });
      } else {
        current.count += 1;
        if (kind === "file") current.fileCount += 1;
        else current.folderCount += 1;
        if (explicit && !current.explicit) {
          current.name = tag.name;
          current.color = tag.color;
          current.explicit = true;
        }
      }
    });
  };
  files
    .filter((file) => includeTrash || isActiveFile(file))
    .forEach((file) => addRecord(file, "file"));
  folders.forEach((folder) => addRecord(folder, "folder"));
  return [...catalog.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"),
  );
}

function tagUsageText(tag) {
  return [
    tag.fileCount
      ? `${tag.fileCount} arquivo${tag.fileCount === 1 ? "" : "s"}`
      : "",
    tag.folderCount
      ? `${tag.folderCount} pasta${tag.folderCount === 1 ? "" : "s"}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function tagTextColor(color) {
  const hex = isTagColor(color) ? color.slice(1) : "8590a2";
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  return red * 0.299 + green * 0.587 + blue * 0.114 > 165
    ? "#172b4d"
    : "#ffffff";
}

function tagInlineStyle(tag) {
  const color = isTagColor(tag?.color)
    ? tag.color.toLowerCase()
    : defaultTagColor(tag?.name);
  return `--tag-bg:${color};--tag-fg:${tagTextColor(color)}`;
}

function renderTagPills(value, options = {}) {
  const entries = normalizeTagEntries(value);
  if (!entries.length)
    return options.emptyText
      ? `<span class="tag-empty-inline">${esc(options.emptyText)}</span>`
      : "";
  return entries
    .map((tag) => {
      if (options.interactive)
        return `<button class="tag-chip" type="button" data-card-tag="${esc(tag.key)}" style="${tagInlineStyle(tag)}" title="Filtrar por ${esc(tag.name)}">${esc(tag.name)}</button>`;
      return `<span class="tag-chip" style="${tagInlineStyle(tag)}">${esc(tag.name)}</span>`;
    })
    .join("");
}
function parseCustomFields(value) {
  const fields = {};
  String(value || "")
    .split(",")
    .forEach((pair) => {
      const [key, ...rest] = pair.split(":");
      const cleanKey = (key || "").trim();
      const cleanValue = rest.join(":").trim();
      if (cleanKey && cleanValue) fields[cleanKey] = cleanValue;
    });
  return fields;
}
function customFieldsToText(fields) {
  return Object.entries(fields || {})
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
}
function customFieldSummary(file) {
  const entries = Object.entries(file.customFields || {}).slice(0, 2);
  return entries.map(([k, v]) => `${k}: ${v}`).join(" · ");
}
function dateSummary(file) {
  const parts = [];
  if (file.eventDate) parts.push(`Data ${formatCardDate(file.eventDate)}`);
  if (file.dueDate) parts.push(`Limite ${formatCardDate(file.dueDate)}`);
  return parts.join(" · ");
}
function formatCardDate(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(value || "");
}
function normalizeNotes(value) {
  return Array.isArray(value)
    ? value.filter((n) => n && n.text).slice(0, 20)
    : [];
}
function showToast(msg, type = "") {
  toast.textContent = msg;
  toast.className = "toast show " + type;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("show"), 3200);
}

async function refreshSyncStatus() {
  const summary = await getSyncSummary();
  const el = $("syncStatus");
  if (currentSyncState !== "syncing" && currentSyncState !== "error") {
    el.dataset.state =
      summary.invalidBatches || summary.pending ? "pending" : "local";
    el.textContent = summary.invalidBatches
      ? `Sincronização parcial · ${summary.invalidBatches} lote(s) inválido(s) no Drive`
      : summary.pending
        ? summary.pending + " alteração(ões) sem cópia no Drive"
        : "Biblioteca local pronta";
  }
  const badge = $("syncSummaryBtn");
  const text = $("syncSummaryText");
  if (!badge || !text) return;
  const connected = driveManager
    ?.getAccounts()
    .some((account) => account.connected);
  const syncAt = Number(localStorage.getItem(LAST_SYNC_AT_KEY) || 0);
  let state = "disconnected";
  let label = "Drive desconectado";
  if (connected && currentSyncState === "error") {
    state = "error";
    label = "Erro ao sincronizar";
  } else if (connected && currentSyncState === "syncing") {
    state = "syncing";
    label = "Sincronizando…";
  } else if (summary.invalidBatches) {
    state = "pending";
    label = "Sincronização parcial";
  } else if (summary.pending) {
    state = "pending";
    label = `${summary.pending} pendente${summary.pending === 1 ? "" : "s"}`;
  } else if (connected && currentSyncState === "synced" && syncAt) {
    state = "synced";
    label = `Sincronizado às ${new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(syncAt)}`;
  } else if (connected) {
    state = "connected";
    label = "Drive conectado";
  }
  if (badge.dataset.state !== state) {
    const symbols = {
      synced: "Check",
      connected: "Cloud",
      pending: "Clock3",
      syncing: "RefreshCw",
      error: "ShieldAlert",
      disconnected: "Cloud",
    };
    badge.querySelector(".sync-summary-icon").innerHTML = icon(symbols[state]);
    badge.dataset.state = state;
  }
  text.textContent = label;
  $("settingsSyncSummary").textContent = label;
  void refreshHallSyncStatus();
  badge.title = `${label}. Abrir configurações de sincronização.`;
  badge.setAttribute("aria-label", badge.title);
}
async function refreshHallSyncStatus() {
  const scope = activeAccountView;
  if (scope === "all") {
    $("hallSyncStatus").textContent =
      $("syncSummaryText")?.textContent || "Salvo neste navegador";
    return;
  }
  try {
    const summary = await getSyncSummary(scope);
    if (activeAccountView === scope)
      $("hallSyncStatus").textContent = summary.invalidBatches
        ? `Sincronização parcial · ${summary.invalidBatches} lote(s) inválido(s)`
        : summary.pending
          ? `${summary.pending} pendente${summary.pending === 1 ? "" : "s"} neste escopo`
          : "Sem alterações pendentes neste escopo";
  } catch {
    /* Keep the last known count when local storage is unavailable. */
  }
}
window.addEventListener("vault-sync", ({ detail }) => {
  currentSyncState = detail.state;
  if (detail.state === "synced")
    localStorage.setItem(LAST_SYNC_AT_KEY, String(Date.now()));
  refreshSyncStatus();
  if (legacyMigrationState === "running") return;
  if (["error", "empty"].includes(legacyMigrationState)) return;
  $("syncStatus").textContent = detail.message;
  $("syncStatus").dataset.state = detail.state;
  if (legacyMigrationState === "pending" && detail.state === "synced") {
    legacyMigrationState = "synced";
    legacyMigrationMessage = "Metadados do Firebase sincronizados no Drive.";
  }
  refreshLegacyNotice();
});
$("syncNowBtn").onclick = async () => {
  const connected =
    driveManager?.getAccounts().filter((a) => a.connected) || [];
  if (!connected.length) {
    openAccountsModal();
    return;
  }
  $("syncNowBtn").disabled = true;
  try {
    if (getLegacyConfig()) {
      await runLegacyMigration();
      return;
    }
    await Promise.all(connected.map((a) => syncAccount(a.slot)));
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    $("syncNowBtn").disabled = false;
  }
};
$("compactIndexesBtn").onclick = async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const slot = await chooseAccountSlot("Conta para consolidar");
    const confirmed = await openConfirmDialog({
      title: "Consolidar histórico do Drive",
      message: `Reunir os lotes de ${accountLabel(slot)} e enviar os lotes anteriores à lixeira após verificar o novo índice? Os arquivos da biblioteca serão preservados.`,
      confirmText: "Consolidar",
    });
    if (!confirmed) return;
    button.dataset.running = "true";
    showToast("Consolidando histórico…");
    const { archived } = await compactDriveIndexes(slot);
    await syncAccount(slot);
    showToast(
      archived
        ? `${archived} lote(s) antigo(s) enviado(s) à lixeira`
        : "O histórico já está consolidado",
      "success",
    );
  } catch (error) {
    if (error.message !== "Operação cancelada")
      showToast(error.message, "error");
  } finally {
    delete button.dataset.running;
    button.disabled = false;
  }
};

function getLegacyConfig() {
  let stored;
  try {
    stored = JSON.parse(
      localStorage.getItem("vault_legacy_firebase") || "null",
    );
  } catch {
    /* Fall back to the original saved configuration. */
  }
  const candidate = [stored, currentConfig, savedCfg].find(
    (cfg) => cfg?.projectId && cfg?.apiKey,
  );
  if (!candidate) return null;
  return Object.fromEntries(
    [
      "apiKey",
      "projectId",
      "authDomain",
      "storageBucket",
      "messagingSenderId",
      "appId",
    ]
      .filter((key) => candidate[key])
      .map((key) => [key, candidate[key]]),
  );
}

function rememberLegacyForm() {
  const projectId = $("cfg_firebaseProjectId").value.trim();
  const apiKey = $("cfg_firebaseApiKey").value.trim();
  if (projectId && apiKey) {
    const previous = getLegacyConfig();
    localStorage.setItem(
      "vault_legacy_firebase",
      JSON.stringify({
        ...(previous?.projectId === projectId ? previous : {}),
        projectId,
        apiKey,
      }),
    );
  }
}

function refreshLegacyNotice() {
  const notice = $("legacyMigrationNotice");
  notice.hidden =
    legacyMigrationState === "synced" ||
    (legacyMigrationState === "idle" && !getLegacyConfig());
  $("legacyMigrationMessage").textContent =
    legacyMigrationMessage ||
    "Seu acervo antigo não aparece? Recupere os metadados do Firebase e guarde uma cópia no Drive.";
  $("legacyMigrationAction").disabled = legacyMigrationState === "running";
  $("legacyImportBtn").disabled = legacyMigrationState === "running";
  $("legacyMigrationAction").textContent =
    legacyMigrationState === "pending"
      ? "Conectar Drive"
      : "Recuperar do Firebase";
}

function migrationProgress(message, state = "running") {
  legacyMigrationState = state;
  legacyMigrationMessage = message;
  $("syncStatus").textContent = message;
  $("syncStatus").dataset.state = state === "running" ? "syncing" : state;
  $("legacyMigrationStatus").textContent = message;
  document.body.dataset.migration = state;
  refreshLegacyNotice();
}

function runLegacyMigration({ force = false } = {}) {
  if (legacyMigrationTask) return legacyMigrationTask;
  const cfg = getLegacyConfig();
  if (!cfg) {
    refreshLegacyNotice();
    return Promise.resolve();
  }
  legacyMigrationTask = (async () => {
    migrationProgress("Preparando a migração Firebase → Drive…");
    try {
      const { migrateLegacyToDrive } =
        await import("./modules/legacy-import.js");
      const result = await migrateLegacyToDrive(cfg, db, {
        force,
        getAccounts: () => driveManager?.getAccounts() || [],
        onProgress: (message) => migrationProgress(message),
      });
      const counts = `${result.files} arquivo(s) e ${result.folders} pasta(s)`;
      const message =
        result.state === "empty"
          ? "Nenhum metadado encontrado no Firebase. Confira o projeto de origem; a migração não foi marcada como concluída."
          : result.state === "synced"
            ? `${counts} lidos do Firebase. Metadados sincronizados no Drive.`
            : `${counts} lidos do Firebase e disponíveis neste navegador. Conecte as contas de origem para concluir a cópia no Drive.`;
      migrationProgress(message, result.state);
      return result;
    } catch (error) {
      const hint = /permission-denied|insufficient permissions/i.test(
        error.message,
      )
        ? "O Firebase recusou a leitura. Confira o projeto e as permissões existentes; não torne o banco público."
        : error.message;
      migrationProgress(
        `Migração pendente: ${hint} Os dados já importados foram preservados.`,
        "error",
      );
    } finally {
      legacyMigrationTask = null;
      refreshLegacyNotice();
    }
  })();
  return legacyMigrationTask;
}

$("legacyImportBtn").onclick = async () => {
  if (
    !$("cfg_firebaseProjectId").value.trim() ||
    !$("cfg_firebaseApiKey").value.trim()
  ) {
    $("legacyFirebaseConfig").open = true;
    showConfigError(
      "Informe o Project ID e a API Key do Firebase usado na versão anterior.",
    );
    $("cfg_firebaseProjectId").focus();
    return;
  }
  rememberLegacyForm();
  configModal.style.display = "none";
  await runLegacyMigration({ force: true });
};
$("legacyMigrationAction").onclick = () => {
  if (legacyMigrationState === "pending") {
    openAccountsModal();
    return;
  }
  openConfigModal(true);
  $("legacyFirebaseConfig").open = true;
  $("cfg_firebaseProjectId").focus();
};
if (savedCfg?.projectId && !localStorage.getItem("vault_legacy_firebase"))
  localStorage.setItem("vault_legacy_firebase", JSON.stringify(savedCfg));
filesWorkspace.addEventListener("click", (event) => {
  if (!event.target.closest("[data-library-clear]")) return;
  minimumRating = 0;
  $("ratingFilter").value = "0";
  currentSearch = "";
  searchInput.value = "";
  activeSearchTags.clear();
  renderTagSearchOptions();
  activeAccountView = "all";
  accountViewSelect.value = "all";
  localStorage.setItem("vault_drive_account_view", "all");
  reconcileLibraryTabs();
  openLibraryView({ contentScope: "all", resetAdvancedFilters: true });
});
let muralReady;

function loadMural() {
  muralReady ||= import("./modules/mural.js")
    .then(({ createMural }) =>
      createMural({
        getDb: openLocalStore,
        getFiles: () => files,
        getAccounts: () =>
          driveManager?.getAccounts() || normalizeDriveAccounts([]),
        getThumbnail: (file) => mediaThumbUrl(file, 600, 400),
        hydrate: hydrateDriveThumbnails,
        openFile: (file) => {
          lightboxFiles = files.filter((f) => !f.deletedAt);
          openLightbox(file);
        },
        askFields: openFieldsDialog,
        confirm: openConfirmDialog,
        toast: showToast,
      }),
    )
    .catch((error) => {
      muralReady = null;
      throw error;
    });
  return muralReady;
}
const libraryWallpaper = createLibraryWallpaper();
libraryWallpaper.ready.catch((error) =>
  console.warn("Fundo da Biblioteca indisponível", error),
);
let wallpaperStudioReady;

function loadWallpaperStudio() {
  wallpaperStudioReady ||= import("./modules/wallpaper.js")
    .then(({ createWallpaperStudio }) =>
      createWallpaperStudio({
        getPhotos: () =>
          files.filter(
            (file) =>
              file.fileType === "image" &&
              !file.deletedAt &&
              !file.privateVault,
          ),
        getThumbnail: (file) => mediaThumbUrl(file, 320, 240),
        loadThumbnail: (file) =>
          isGoogleDriveRecord(file)
            ? loadDriveThumbnail(file)
            : Promise.resolve(mediaThumbUrl(file, 320, 240)),
        getBlob: fetchStoredBlob,
        toast: showToast,
        applyWallpaper: (blob) => libraryWallpaper.apply(blob),
        clearWallpaper: () => libraryWallpaper.clear(),
        hasWallpaper: () => libraryWallpaper.isActive(),
        openLibrary: () => openLibraryView(),
      }),
    )
    .catch((error) => {
      wallpaperStudioReady = null;
      throw error;
    });
  return wallpaperStudioReady;
}

async function openWallpaperSection() {
  if (!$("wallpaperStyles")) {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = "./styles/wallpaper.css";
    sheet.id = "wallpaperStyles";
    sheet.onerror = () => sheet.remove();
    document.head.append(sheet);
  }
  navState.section = "wallpaper";
  syncSectionUI();
  renderBreadcrumb();
  renderGrid();
  try {
    const studio = await loadWallpaperStudio();
    if (navState.section === "wallpaper") studio.open();
  } catch (error) {
    showToast(
      "Não foi possível carregar os wallpapers. " + error.message,
      "error",
    );
  }
}
$("navWallpaper").onclick = openWallpaperSection;
$("openWallpaperStudio").onclick = () => {
  setPanelOpen(toolsPanel, $("toolsPanelToggle"), false);
  openWallpaperSection();
};
$("navMural").onclick = async () => {
  navState.section = "mural";
  syncSectionUI();
  renderBreadcrumb();
  renderGrid();
  try {
    const mural = await loadMural();
    if (navState.section === "mural") await mural.open();
  } catch (error) {
    showToast("Não foi possível carregar o mural. " + error.message, "error");
  }
};
privateVaultUI = installPrivateVault({
  getDb: openLocalStore,
  getBlob: fetchStoredBlob,
  muted: () => privacy.muted(),
  formatSize: fmtSize,
  toast: showToast,
  openSection: () => {
    libraryTabs.active.selectMode = false;
    libraryTabs.active.selectedIds.clear();
    updateBulkBar();
    navState.section = "vault";
    syncSectionUI();
    breadcrumb.textContent = "Cofre privado";
    renderGrid();
    sidebar.classList.remove("mobile-open");
  },
  beforeProtect: scrubPrivateTraces,
});
$("navPrivate").onclick = () => privateVaultUI.open();
$("hallPrivateBtn").onclick = () => privateVaultUI.open();
$("hallAccountsBtn").onclick = () => openAccountsModal($("hallAccountsBtn"));
$("ratingFilter").onchange = (event) => {
  minimumRating = Number(event.target.value);
  libraryTabs.active.visibleLimit = PAGE_SIZE;
  renderGrid();
};
$("folderActionLink").onclick = () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder)
    editFolderLinks(folder).catch((e) => showToast(e.message, "error"));
};
$("folderActionLayout").onclick = () => {
  const folder = folderForActions;
  closeFolderActionsModal();
  if (folder)
    editFolderLayout(folder).catch((e) => showToast(e.message, "error"));
};
hallUI = createHall({
  getState: () => ({
    files,
    settings: hallSettings,
    scope: activeAccountView,
    accountOf: recordAccountSlot,
    accountName: (slot) => accountLabel(slot),
    favoriteFolders: visiblePinnedFolders,
    openFolder: setCurrentFolder,
    pathFor: (file) => getFolderPath(file.folderId)
      .filter(({ id }) => matchesAccountView(getFolder(id)))
      .map(({ name }) => name).join(" / "),
    recentlyOpened: () => recentlyViewed
      .map(({ id }) => fileById.get(id))
      .filter((file) => file && !file.privateVault && !file.deletedAt && matchesAccountView(file)),
    resumeDetails: (file) => {
      if (!file.mangaProgress) return null;
      const chapter = getFolder(file.mangaProgress.folderId || file.folderId);
      if (!chapter || !matchesAccountView(chapter)) return null;
      const work = getFolder(chapter.parentId);
      const pages = (activeFilesByFolder.get(chapter.id) || [])
        .filter(page => page.fileType === "image" && !page.privateVault && matchesAccountView(page))
        .sort(comparePageFiles);
      const page = pages.findIndex(({ id }) => id === file.id) + 1;
      return {
        title: work && matchesAccountView(work) ? work.name : chapter.name,
        subtitle: page ? `${chapter.name} · Página ${page} de ${pages.length}` : chapter.name,
        page,
        total: page ? pages.length : 0,
      };
    },
    available: (file) =>
      !file.missing &&
      (!isGoogleDriveRecord(file) ||
        !!driveManager?.isConnected(recordAccountSlot(file))),
    openAccounts: () => openAccountsModal(),
  }),
  saveSettings: saveScopeSettings,
  saveFile: (id, data) => updateDoc(doc(db, "vault_files", id), data),
  saveFiles: (patches) =>
    updateCatalogBatch(
      db,
      patches.map(({ id, ...data }) => ({
        collection: "vault_files",
        id,
        data,
      })),
    ),
  openFile: (file, list) => {
    lightboxFiles = list;
    if (file.mangaProgress) openMangaReader(file, { useLibraryScope: false });
    else openLightbox(file);
  },
  thumbnail: mediaThumbUrl,
  hydrate: hydrateDriveThumbnails,
  ask: openFieldsDialog,
  confirm: openConfirmDialog,
  toast: showToast,
  escape: esc,
});
installInterface();
hydrateIcons();

libraryTabBar = installLibraryTabBar($("libraryTabBar"), {
  tabs: libraryTabs,
  location: describeLibraryLocation,
  command: changeLibraryTab,
  reorder: reorderLibraryTab,
  isItemDrag: isLibraryItemDrag,
  drop: dropOnLibraryTab,
});
libraryPaneView = installLibraryPanes($("libraryPanes"), $("content"), {
  activate: (id) => changeLibraryTab("activate", id),
  isItemDrag: isLibraryItemDrag,
  drop: dropOnLibraryTab,
  location: describeLibraryLocation,
  canGoUp: (tab) => tab.folderId !== ROOT_ID,
  scroll: saveLibraryScroll,
  more(tab) {
    tab.visibleLimit += PAGE_SIZE;
    renderGrid();
    persistNavigationMemory();
  },
  shelfPage: changeMangaShelfPage,
  navigate: (command, tab, folderId) => {
    if (!tab) return;
    if (tab.id !== libraryTabs.active.id) changeLibraryTab("activate", tab.id);
    dispatchNavigation(command, { folderId });
  },
});
$("libraryBack").onclick = () => travelLibraryTab("back");
$("libraryForward").onclick = () => travelLibraryTab("forward");
if (navState.section === "files") renderGrid();
