import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  LogIn,
  LogOut,
  Printer,
  Search,
  Shield,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { getTranslations } from '../i18n';
import {
  ACCOUNT_STATUSES,
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEPARTMENTS,
  STAFF_CATEGORIES,
  type AccountCreationStatus,
  type AdminAllowlistEntry,
  type ApprovalStatus,
  type AuditLogEntry,
  type DepartmentCode,
  type Language,
  type StaffCategory,
  type StaffRegistration,
} from '../types';
import {
  addAdminToAllowlist,
  approveRegistration,
  checkIsAuthorizedAdmin,
  deleteRegistrationRecord,
  editRegistrationRecord,
  fetchAdminAllowlist,
  logAuditEvent,
  rejectRegistration,
  removeAdminFromAllowlist,
  updateAccountCreationStatus,
} from '../services/registrationService';
import {
  downloadHandoverReportFile,
  exportApprovedToXlsx,
  formatRegistrationDate,
} from '../services/exportService';
import { maskNationalId, maskPhone } from '../utils/validation';
import { ExportsAndSheetsPanel } from './ExportsAndSheetsPanel';

interface AdminDashboardProps {
  lang: Language;
}

type AdminTab = 'roster' | 'handover' | 'exports' | 'audit' | 'admins';

export function AdminDashboard({ lang }: AdminDashboardProps) {
  const t = getTranslations(lang);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checkingAdmin, setCheckingAdmin] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('roster');
  const [registrations, setRegistrations] = useState<StaffRegistration[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [adminsList, setAdminsList] = useState<AdminAllowlistEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Filters & PII visibility
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState<DepartmentCode | 'ALL'>('ALL');
  const [catFilter, setCatFilter] = useState<StaffCategory | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<ApprovalStatus | 'ALL'>('ALL');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [revealPii, setRevealPii] = useState(false);

  // Action states & Modals
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [copiedFormLink, setCopiedFormLink] = useState(false);
  const [toolbarFeedback, setToolbarFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StaffRegistration | null>(null);
  const [rejectNotes, setRejectNotes] = useState('');
  const [editTarget, setEditTarget] = useState<StaffRegistration | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    nationalId: '',
    phone: '',
    jobTitle: '',
    staffCategory: 'Doctor' as StaffCategory,
    department: 'ICU1' as DepartmentCode,
    reviewNotes: '',
  });
  const [editError, setEditError] = useState('');
  const [showHandoverModal, setShowHandoverModal] = useState(false);
  const [opsRefDrafts, setOpsRefDrafts] = useState<Record<string, string>>({});

  // Admin allowlist form
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [adminFormMsg, setAdminFormMsg] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError('');
      if (!nextUser) {
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }
      setCheckingAdmin(true);
      try {
        const ok = await checkIsAuthorizedAdmin(nextUser.email);
        setIsAdmin(ok);
      } catch {
        setIsAdmin(false);
      } finally {
        setCheckingAdmin(false);
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user || !isAdmin) return;

    setLoadingData(true);
    const regPath = 'registrations';
    const regQuery = query(
      collection(db, regPath),
      orderBy('createdAt', 'desc'),
      limit(500)
    );
    const unsubRegs = onSnapshot(
      regQuery,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as StaffRegistration);
        setRegistrations(rows);
        setLoadingData(false);
      },
      (err) => {
        setLoadingData(false);
        handleFirestoreError(err, OperationType.LIST, regPath);
      }
    );

    const auditPath = 'auditLogs';
    const auditQuery = query(
      collection(db, auditPath),
      orderBy('createdAt', 'desc'),
      limit(200)
    );
    const unsubAudit = onSnapshot(
      auditQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          ...(d.data() as Omit<AuditLogEntry, 'id'>),
          id: d.id,
        }));
        setAuditLogs(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, auditPath);
      }
    );

    void fetchAdminAllowlist().then(setAdminsList).catch(() => {});

    return () => {
      unsubRegs();
      unsubAudit();
    };
  }, [authReady, user, isAdmin]);

  // Detect duplicate phones or duplicate normalized names across registrations
  const duplicateFlags = useMemo(() => {
    const phoneCounts = new Map<string, number>();
    const nameCounts = new Map<string, number>();
    for (const r of registrations) {
      phoneCounts.set(r.phone, (phoneCounts.get(r.phone) || 0) + 1);
      const normName = r.fullName.trim().toLowerCase().replace(/\s+/g, ' ');
      nameCounts.set(normName, (nameCounts.get(normName) || 0) + 1);
    }

    const flagged = new Set<string>();
    for (const r of registrations) {
      const normName = r.fullName.trim().toLowerCase().replace(/\s+/g, ' ');
      if ((phoneCounts.get(r.phone) || 0) > 1 || (nameCounts.get(normName) || 0) > 1) {
        flagged.add(r.registrationId);
      }
    }
    return flagged;
  }, [registrations]);

  const filteredRegistrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return registrations.filter((r) => {
      if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
      if (catFilter !== 'ALL' && r.staffCategory !== catFilter) return false;
      if (statusFilter !== 'ALL' && r.approvalStatus !== statusFilter) return false;
      if (duplicatesOnly && !duplicateFlags.has(r.registrationId)) return false;
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        r.registrationId.toLowerCase().includes(q) ||
        r.jobTitle.toLowerCase().includes(q) ||
        r.nationalIdLast4.includes(q) ||
        (revealPii && r.nationalId.includes(q)) ||
        (revealPii && r.phone.includes(q))
      );
    });
  }, [registrations, deptFilter, catFilter, statusFilter, duplicatesOnly, duplicateFlags, searchQuery, revealPii]);

  const stats = useMemo(() => {
    const total = registrations.length;
    const pending = registrations.filter((r) => r.approvalStatus === 'PENDING_REVIEW').length;
    const approved = registrations.filter((r) => r.approvalStatus === 'APPROVED').length;
    const opsCreated = registrations.filter(
      (r) => r.approvalStatus === 'APPROVED' && r.accountCreationStatus !== 'NOT_CREATED'
    ).length;

    const byDept = DEPARTMENTS.map((dept) => {
      const list = registrations.filter((r) => r.department === dept);
      return {
        dept,
        total: list.length,
        doctors: list.filter((r) => r.staffCategory === 'Doctor').length,
        nursing: list.filter((r) => r.staffCategory === 'Nursing').length,
        approved: list.filter((r) => r.approvalStatus === 'APPROVED').length,
        opsReady: list.filter(
          (r) => r.approvalStatus === 'APPROVED' && r.accountCreationStatus !== 'NOT_CREATED'
        ).length,
      };
    });

    return { total, pending, approved, opsCreated, byDept };
  }, [registrations]);

  async function handleSignIn() {
    setAuthError('');
    setSigningIn(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  async function handleApprove(reg: StaffRegistration) {
    setActionBusyId(reg.registrationId);
    try {
      await approveRegistration(reg);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleConfirmReject(e: FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setActionBusyId(rejectTarget.registrationId);
    try {
      await rejectRegistration(rejectTarget, rejectNotes);
      setRejectTarget(null);
      setRejectNotes('');
    } finally {
      setActionBusyId(null);
    }
  }

  function openEditModal(reg: StaffRegistration) {
    setEditTarget(reg);
    setEditForm({
      fullName: reg.fullName,
      nationalId: reg.nationalId,
      phone: reg.phone,
      jobTitle: reg.jobTitle,
      staffCategory: reg.staffCategory,
      department: reg.department,
      reviewNotes: reg.reviewNotes || '',
    });
    setEditError('');
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setEditError('');
    setActionBusyId(editTarget.registrationId);
    try {
      await editRegistrationRecord(editTarget, editForm);
      setEditTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Edit failed';
      if (msg === 'DUPLICATE_NATIONAL_ID') setEditError(t.errDuplicateNid);
      else if (msg.startsWith('INVALID_NID')) setEditError(t.errNidFormat);
      else if (msg === 'INVALID_PHONE') setEditError(t.errPhone);
      else setEditError(msg);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDelete(reg: StaffRegistration) {
    setActionBusyId(reg.registrationId);
    try {
      await deleteRegistrationRecord(reg);
      setConfirmDeleteId(null);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleAccountStatusChange(
    reg: StaffRegistration,
    status: AccountCreationStatus
  ) {
    setActionBusyId(reg.registrationId);
    try {
      const refCode = opsRefDrafts[reg.registrationId] ?? reg.opsReferenceCode ?? '';
      await updateAccountCreationStatus(reg, status, refCode);
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleCopyFormLink() {
    try {
      const url = `${window.location.origin}${window.location.pathname}`;
      await navigator.clipboard.writeText(url);
      setCopiedFormLink(true);
      setTimeout(() => setCopiedFormLink(false), 2000);
    } catch {
      // ignore
    }
  }

  async function handleQuickExportExcel() {
    setToolbarFeedback(null);
    try {
      const count = exportApprovedToXlsx(registrations);
      await logAuditEvent({
        action: 'EXPORT_XLSX',
        targetRegistrationId: 'EXPORT-XLSX',
        targetName: `${count} Approved Staff`,
        details: `Exported ${count} approved Toukh Hospital staff records to multi-sheet .xlsx (ALL STAFF + ICU1/ICU2/ICU3/CCU/NICU).`,
      });
      setToolbarFeedback({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم تصدير ${count} سجل معتمد إلى شيت Excel بنجاح.`
            : `Exported ${count} approved records into 6-sheet Excel workbook.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_APPROVED_RECORDS') {
        setToolbarFeedback({ type: 'err', text: t.noApprovedExportErr });
      } else {
        setToolbarFeedback({ type: 'err', text: String(err) });
      }
    }
  }

  async function handleAddAdmin(e: FormEvent) {
    e.preventDefault();
    setAdminFormMsg('');
    if (!newAdminEmail.includes('@') || newAdminName.trim().length < 2) {
      setAdminFormMsg(t.adminValidationErr);
      return;
    }
    try {
      await addAdminToAllowlist(newAdminEmail, newAdminName);
      setNewAdminEmail('');
      setNewAdminName('');
      const updated = await fetchAdminAllowlist();
      setAdminsList(updated);
      setAdminFormMsg(t.adminAddedMsg);
    } catch (err) {
      setAdminFormMsg(err instanceof Error ? err.message : 'Failed to add administrator.');
    }
  }

  async function handleRemoveAdmin(email: string) {
    await removeAdminFromAllowlist(email);
    const updated = await fetchAdminAllowlist();
    setAdminsList(updated);
  }

  async function handleDownloadHandoverReport() {
    try {
      const count = downloadHandoverReportFile(registrations, user?.email || 'admin');
      await logAuditEvent({
        action: 'EXPORT_HANDOVER',
        targetRegistrationId: 'HANDOVER-REPORT',
        targetName: `${count} Approved Staff`,
        details: `Downloaded consolidated Toukh Hospital employee handover report (${count} approved staff).`,
      });
    } catch {
      // handled cleanly in modal
    }
  }

  if (!authReady || checkingAdmin) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
          {t.verifyingSession}
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3 text-teal-800">
            <Shield className="w-6 h-6 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900">{t.adminGateTitle}</h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed">{t.adminGateSubtitle}</p>
          {authError && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800">
              {authError}
            </div>
          )}
          <button
            type="button"
            onClick={handleSignIn}
            disabled={signingIn}
            className="w-full min-h-[48px] px-5 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 rounded-lg flex items-center justify-center gap-2 transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>{signingIn ? t.signingInBtn : t.signInGoogleBtn}</span>
          </button>
        </div>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="max-w-xl mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4">
          <h1 className="text-xl font-bold text-slate-900">{t.unauthorizedTitle}</h1>
          <p className="text-sm text-slate-600">{t.unauthorizedSubtitle}</p>
          <div className="text-xs font-mono-tabular text-slate-500">
            {t.signedInAs} {user.email}
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{t.signOutBtn}</span>
          </button>
        </div>
      </main>
    );
  }

  const approvedList = registrations.filter((r) => r.approvalStatus === 'APPROVED');

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Workspace Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs text-slate-500">
            {t.brandName} · {t.hospitalName} · {t.platformTitle}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">{t.navAdmin}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs text-slate-600 font-mono-tabular">
            {t.signedInAs} {user.email}
          </span>
          <button
            type="button"
            onClick={handleCopyFormLink}
            className="min-h-[40px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {copiedFormLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
            <span>{copiedFormLink ? t.copiedRegLinkBtn : t.copyRegLinkBtn}</span>
          </button>
          <button
            type="button"
            onClick={handleQuickExportExcel}
            className="min-h-[40px] px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t.quickExportExcelBtn}</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[40px] px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t.signOutBtn}</span>
          </button>
        </div>
      </div>

      {toolbarFeedback && (
        <div
          className={`border rounded-lg px-4 py-3 text-xs sm:text-sm ${
            toolbarFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {toolbarFeedback.text}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t.kpiTotal}</div>
          <div className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {stats.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t.kpiPending}</div>
          <div className="text-2xl font-bold font-mono-tabular text-amber-700 mt-1">
            {stats.pending}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t.kpiApproved}</div>
          <div className="text-2xl font-bold font-mono-tabular text-emerald-700 mt-1">
            {stats.approved}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">{t.kpiOpsCreated}</div>
          <div className="text-2xl font-bold font-mono-tabular text-teal-800 mt-1">
            {stats.opsCreated}
          </div>
        </div>
      </div>

      {/* Department Statistics Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">{t.deptBreakdownTitle}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm text-start">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pe-4 font-medium text-start">{t.colDept}</th>
                <th className="py-2 px-3 font-medium text-end">{t.categoryDoctor}</th>
                <th className="py-2 px-3 font-medium text-end">{t.categoryNursing}</th>
                <th className="py-2 px-3 font-medium text-end">{t.kpiTotal}</th>
                <th className="py-2 px-3 font-medium text-end">{t.kpiApproved}</th>
                <th className="py-2 ps-3 font-medium text-end">{t.kpiOpsCreated}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {stats.byDept.map((row) => (
                <tr key={row.dept} className="hover:bg-slate-50/70">
                  <td className="py-2 pe-4 font-semibold font-mono-tabular text-slate-900">
                    {row.dept}
                  </td>
                  <td className="py-2 px-3 font-mono-tabular text-end text-slate-700">
                    {row.doctors}
                  </td>
                  <td className="py-2 px-3 font-mono-tabular text-end text-slate-700">
                    {row.nursing}
                  </td>
                  <td className="py-2 px-3 font-mono-tabular text-end font-medium text-slate-900">
                    {row.total}
                  </td>
                  <td className="py-2 px-3 font-mono-tabular text-end text-emerald-700">
                    {row.approved}
                  </td>
                  <td className="py-2 ps-3 font-mono-tabular text-end text-teal-800">
                    {row.opsReady}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Admin Workspace Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl overflow-x-auto">
        {(
          [
            ['roster', t.tabRoster],
            ['handover', t.tabHandover],
            ['exports', t.tabExports],
            ['audit', t.tabAudit],
            ['admins', t.tabAdmins],
          ] as Array<[AdminTab, string]>
        ).map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => setActiveTab(tabKey)}
            className={`min-h-[40px] px-4 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tabKey
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: STAFF ROSTER */}
      {activeTab === 'roster' && (
        <section className="space-y-4">
          {/* Search & Filters */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full min-h-[42px] ps-9 pe-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value as DepartmentCode | 'ALL')}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="ALL">{t.filterAllDepts}</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value as StaffCategory | 'ALL')}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="ALL">{t.filterAllCats}</option>
                  {STAFF_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {t.categoryLabels[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as ApprovalStatus | 'ALL')}
                  className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="ALL">{t.filterAllStatuses}</option>
                  <option value="PENDING_REVIEW">{t.approvalLabels.PENDING_REVIEW}</option>
                  <option value="APPROVED">{t.approvalLabels.APPROVED}</option>
                  <option value="REJECTED">{t.approvalLabels.REJECTED}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDuplicatesOnly((v) => !v)}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 transition-colors ${
                    duplicatesOnly
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>
                    {t.filterDuplicatesOnly} ({duplicateFlags.size})
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRevealPii((v) => !v)}
                className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 transition-colors"
              >
                {revealPii ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{revealPii ? t.hidePiiBtn : t.revealPiiBtn}</span>
              </button>
            </div>
          </div>

          {/* Roster Content */}
          {loadingData ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              {t.loadingRecords}
            </div>
          ) : filteredRegistrations.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <h3 className="text-base font-semibold text-slate-900">{t.emptyRosterTitle}</h3>
              <p className="text-sm text-slate-600 max-w-lg mx-auto">{t.emptyRosterDesc}</p>
              <button
                type="button"
                onClick={handleCopyFormLink}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg inline-flex items-center gap-2 transition-colors"
              >
                {copiedFormLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                <span>{copiedFormLink ? t.copiedRegLinkBtn : t.copyRegLinkBtn}</span>
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm text-start">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-3 px-4 font-semibold text-start whitespace-nowrap">{t.colRegId}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.colFullName}</th>
                      <th className="py-3 px-4 font-semibold text-start whitespace-nowrap">{t.colNationalId}</th>
                      <th className="py-3 px-4 font-semibold text-start whitespace-nowrap">{t.colPhone}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.colDept} · {t.colCategory}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.colJobTitle}</th>
                      <th className="py-3 px-4 font-semibold text-start whitespace-nowrap">{t.colApproval}</th>
                      <th className="py-3 px-4 font-semibold text-end whitespace-nowrap">{t.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRegistrations.map((reg) => {
                      const isDup = duplicateFlags.has(reg.registrationId);
                      const busy = actionBusyId === reg.registrationId;
                      return (
                        <tr key={reg.registrationId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono-tabular text-xs text-slate-800 whitespace-nowrap">
                            <div>{reg.registrationId}</div>
                            <div className="text-[11px] text-slate-400">
                              {formatRegistrationDate(reg.createdAt).slice(0, 10)}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{reg.fullName}</div>
                            {isDup && (
                              <div className="text-[11px] text-amber-700 font-medium flex items-center gap-1 mt-0.5">
                                <AlertTriangle className="w-3 h-3" />
                                <span>{t.duplicateFlagLabel}</span>
                              </div>
                            )}
                            {reg.reviewNotes && (
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[220px]">
                                {reg.reviewNotes}
                              </div>
                            )}
                          </td>
                          <td dir="ltr" className="py-3 px-4 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                            {revealPii ? reg.nationalId : maskNationalId(reg.nationalId)}
                          </td>
                          <td dir="ltr" className="py-3 px-4 font-mono-tabular text-xs text-slate-700 whitespace-nowrap">
                            {revealPii ? reg.phone : maskPhone(reg.phone)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-700">
                            <span className="font-semibold font-mono-tabular text-slate-900">
                              {reg.department}
                            </span>{' '}
                            · {t.categoryLabels[reg.staffCategory]}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700">{reg.jobTitle}</td>
                          <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold">
                            {reg.approvalStatus === 'APPROVED' && (
                              <span className="text-emerald-700 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {t.approvalLabels.APPROVED}
                              </span>
                            )}
                            {reg.approvalStatus === 'PENDING_REVIEW' && (
                              <span className="text-amber-700">
                                {t.approvalLabels.PENDING_REVIEW}
                              </span>
                            )}
                            {reg.approvalStatus === 'REJECTED' && (
                              <span className="text-red-700 flex items-center gap-1">
                                <XCircle className="w-3.5 h-3.5" />
                                {t.approvalLabels.REJECTED}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-end whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {reg.approvalStatus !== 'APPROVED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleApprove(reg)}
                                  className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
                                >
                                  {t.btnApprove}
                                </button>
                              )}
                              {reg.approvalStatus !== 'REJECTED' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRejectTarget(reg);
                                    setRejectNotes(reg.reviewNotes || '');
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-md transition-colors"
                                >
                                  {t.btnReject}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openEditModal(reg)}
                                title={t.btnEdit}
                                className="min-h-[34px] min-w-[34px] p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md inline-flex items-center justify-center transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {confirmDeleteId === reg.registrationId ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDelete(reg)}
                                  className="min-h-[34px] px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                                >
                                  {t.btnDelete}?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setConfirmDeleteId(reg.registrationId)}
                                  title={t.btnDelete}
                                  className="min-h-[34px] min-w-[34px] p-1.5 text-slate-500 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-md inline-flex items-center justify-center transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 2: HOSPITAL OPS ACCOUNT CREATION HANDOVER */}
      {activeTab === 'handover' && (
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3">
            <Shield className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">{t.opsNoticeBanner}</p>
          </div>

          {approvedList.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
              {t.noApprovedExportErr}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm text-start">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-3 px-4 font-semibold text-start">{t.colRegId}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.colFullName}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.colDept} · {t.colCategory}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.opsRefCodeLabel}</th>
                      <th className="py-3 px-4 font-semibold text-start">{t.colAccount}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {approvedList.map((reg) => {
                      const busy = actionBusyId === reg.registrationId;
                      return (
                        <tr key={reg.registrationId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono-tabular text-xs text-slate-800 whitespace-nowrap">
                            {reg.registrationId}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">{reg.fullName}</div>
                            <div className="text-xs text-slate-500">{reg.jobTitle}</div>
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            <span className="font-semibold font-mono-tabular">{reg.department}</span> ·{' '}
                            {t.categoryLabels[reg.staffCategory]}
                          </td>
                          <td className="py-3 px-4">
                            <input
                              type="text"
                              maxLength={60}
                              dir="ltr"
                              value={opsRefDrafts[reg.registrationId] ?? reg.opsReferenceCode ?? ''}
                              onChange={(e) =>
                                setOpsRefDrafts((prev) => ({
                                  ...prev,
                                  [reg.registrationId]: e.target.value,
                                }))
                              }
                              placeholder={t.opsRefCodePlaceholder}
                              className="w-40 min-h-[36px] px-2.5 py-1 text-xs font-mono-tabular bg-slate-50 border border-slate-300 rounded-md"
                            />
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1">
                              {ACCOUNT_STATUSES.map((status) => {
                                const active = reg.accountCreationStatus === status;
                                return (
                                  <button
                                    key={status}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleAccountStatusChange(reg, status)}
                                    className={`min-h-[34px] px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                                      active
                                        ? status === 'ACTIVE'
                                          ? 'bg-emerald-700 text-white border-emerald-700'
                                          : 'bg-teal-700 text-white border-teal-700'
                                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                    }`}
                                  >
                                    {t.accountLabels[status]}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: EXPORTS & GOOGLE SHEETS */}
      {activeTab === 'exports' && (
        <ExportsAndSheetsPanel
          lang={lang}
          registrations={registrations}
          onOpenHandoverReport={() => setShowHandoverModal(true)}
        />
      )}

      {/* TAB 4: AUDIT LOG */}
      {activeTab === 'audit' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">{t.auditEmpty}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-start">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-4 font-semibold text-start">{t.auditColTime}</th>
                    <th className="py-3 px-4 font-semibold text-start">{t.auditColAction}</th>
                    <th className="py-3 px-4 font-semibold text-start">{t.auditColActor}</th>
                    <th className="py-3 px-4 font-semibold text-start">{t.auditColTarget}</th>
                    <th className="py-3 px-4 font-semibold text-start">{t.auditColDetails}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td dir="ltr" className="py-2.5 px-4 font-mono-tabular text-xs text-slate-500 whitespace-nowrap">
                        {formatRegistrationDate(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-teal-800 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">{log.actorEmail}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-900">
                        <span className="font-mono-tabular">{log.targetRegistrationId}</span> ·{' '}
                        {log.targetName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 5: ADMIN ACCESS CONTROL */}
      {activeTab === 'admins' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddAdmin}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 text-slate-900">
              <UserPlus className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-semibold">{t.addAdminBtn}</h3>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t.addAdminEmailLabel}
              </label>
              <input
                type="email"
                dir="ltr"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="admin@holoul.com"
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t.addAdminNameLabel}
              </label>
              <input
                type="text"
                required
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Toukh Operations Admin"
                className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            {adminFormMsg && <p className="text-xs text-slate-700">{adminFormMsg}</p>}
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
            >
              {t.addAdminBtn}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs sm:text-sm text-start">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold text-start">{t.adminColEmail}</th>
                  <th className="py-3 px-4 font-semibold text-start">{t.adminColName}</th>
                  <th className="py-3 px-4 font-semibold text-start">{t.adminColRole}</th>
                  <th className="py-3 px-4 font-semibold text-end">{t.adminColAction}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-slate-900">
                    {BOOTSTRAPPED_ADMIN_EMAIL}
                  </td>
                  <td className="py-3 px-4 text-slate-800">{t.adminPrimaryRole}</td>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-teal-800">SUPER_ADMIN</td>
                  <td className="py-3 px-4 text-end text-xs text-slate-400">{t.adminProtected}</td>
                </tr>
                {adminsList.map((adm) => (
                  <tr key={adm.email}>
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-900">
                      {adm.email}
                    </td>
                    <td className="py-3 px-4 text-slate-800">{adm.displayName}</td>
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-700">{adm.role}</td>
                    <td className="py-3 px-4 text-end">
                      {adm.email !== BOOTSTRAPPED_ADMIN_EMAIL && (
                        <button
                          type="button"
                          onClick={() => handleRemoveAdmin(adm.email)}
                          className="px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded"
                        >
                          {t.adminRemoveBtn}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* REJECT MODAL */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReject}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">{t.modalRejectTitle}</h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-600">
              {rejectTarget.fullName} ({rejectTarget.registrationId}) — {t.modalRejectDesc}
            </p>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700">
                {t.rejectReasonLabel}
              </label>
              <textarea
                rows={3}
                required
                maxLength={500}
                value={rejectNotes}
                onChange={(e) => setRejectNotes(e.target.value)}
                placeholder={t.rejectReasonPlaceholder}
                className="w-full p-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {t.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={actionBusyId === rejectTarget.registrationId}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                {t.confirmRejectBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT MODAL */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">{t.modalEditTitle}</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {editError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800">
                {editError}
              </div>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.fullNameLabel}
                </label>
                <input
                  type="text"
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.nationalIdLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    value={editForm.nationalId}
                    onChange={(e) => setEditForm((p) => ({ ...p, nationalId: e.target.value }))}
                    className="w-full min-h-[40px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.phoneLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    required
                    value={editForm.phone}
                    onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full min-h-[40px] px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.staffCategoryLabel}
                  </label>
                  <select
                    value={editForm.staffCategory}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, staffCategory: e.target.value as StaffCategory }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {STAFF_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {t.categoryLabels[c]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t.departmentLabel}
                  </label>
                  <select
                    value={editForm.department}
                    onChange={(e) =>
                      setEditForm((p) => ({ ...p, department: e.target.value as DepartmentCode }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.jobTitleLabel}
                </label>
                <input
                  type="text"
                  required
                  value={editForm.jobTitle}
                  onChange={(e) => setEditForm((p) => ({ ...p, jobTitle: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t.rejectReasonLabel}
                </label>
                <input
                  type="text"
                  value={editForm.reviewNotes}
                  onChange={(e) => setEditForm((p) => ({ ...p, reviewNotes: e.target.value }))}
                  className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                {t.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={actionBusyId === editTarget.registrationId}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {t.saveChangesBtn}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CONSOLIDATED HANDOVER REPORT MODAL */}
      {showHandoverModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 no-print">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {t.handoverReportTitle}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t.printBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHandoverReport}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t.downloadHtmlBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHandoverModal(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 text-sm" dir="ltr">
              <div className="border-b border-slate-200 pb-4">
                <h4 className="text-lg font-bold text-teal-800">
                  HOLOUL Company — Toukh Hospital Consolidated Handover Report
                </h4>
                <p className="text-xs text-slate-500 mt-1">
                  Target Platform: HOLOUL HOSPITAL OPS · Approved Roster Count: {approvedList.length} · Prepared by {user.email}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-700">
                {t.opsNoticeBanner}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-slate-200">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <th className="py-2 px-3 text-left">Registration ID</th>
                      <th className="py-2 px-3 text-left">Full Name</th>
                      <th className="py-2 px-3 text-left">National ID</th>
                      <th className="py-2 px-3 text-left">Phone</th>
                      <th className="py-2 px-3 text-left">Job Title</th>
                      <th className="py-2 px-3 text-left">Category</th>
                      <th className="py-2 px-3 text-left">Dept</th>
                      <th className="py-2 px-3 text-left">OPS Account Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {approvedList.map((r) => (
                      <tr key={r.registrationId}>
                        <td className="py-2 px-3 font-mono-tabular">{r.registrationId}</td>
                        <td className="py-2 px-3 font-medium">{r.fullName}</td>
                        <td className="py-2 px-3 font-mono-tabular">{r.nationalId}</td>
                        <td className="py-2 px-3 font-mono-tabular">{r.phone}</td>
                        <td className="py-2 px-3">{r.jobTitle}</td>
                        <td className="py-2 px-3">{r.staffCategory}</td>
                        <td className="py-2 px-3 font-semibold">{r.department}</td>
                        <td className="py-2 px-3 font-mono-tabular">{r.accountCreationStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
