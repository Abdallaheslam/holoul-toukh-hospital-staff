import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../firebase';
import { getTranslations } from '../i18n';
import { APPS_SCRIPT_CODE_GS } from '../data/appsScriptTemplate';
import {
  DEPARTMENTS,
  type DepartmentCode,
  type Language,
  type StaffRegistration,
} from '../types';
import {
  exportAllRosterToXlsx,
  exportApprovedToCsv,
  exportApprovedToXlsx,
  formatRegistrationDate,
} from '../services/exportService';
import { logAuditEvent } from '../services/registrationService';

interface ExportsAndSheetsPanelProps {
  lang: Language;
  registrations: StaffRegistration[];
  onOpenHandoverReport: () => void;
}

export function ExportsAndSheetsPanel({
  lang,
  registrations,
  onOpenHandoverReport,
}: ExportsAndSheetsPanelProps) {
  const t = getTranslations(lang);
  const [csvDept, setCsvDept] = useState<DepartmentCode | 'ALL'>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sheetsStatus, setSheetsStatus] = useState<{
    checked: boolean;
    configured: boolean;
  }>({ checked: false, configured: false });
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const approvedRecords = registrations.filter((r) => r.approvalStatus === 'APPROVED');

  useEffect(() => {
    let active = true;
    async function checkBackend() {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch('/api/sheets/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const json = (await res.json()) as { configured?: boolean };
        if (active) {
          setSheetsStatus({ checked: true, configured: Boolean(json.configured) });
        }
      } catch {
        if (active) setSheetsStatus({ checked: true, configured: false });
      }
    }
    void checkBackend();
    return () => {
      active = false;
    };
  }, []);

  async function handleExportXlsx() {
    setFeedback(null);
    try {
      const count = exportApprovedToXlsx(registrations);
      await logAuditEvent({
        action: 'EXPORT_XLSX',
        targetRegistrationId: 'EXPORT-XLSX',
        targetName: `${count} Approved Staff`,
        details: `Exported ${count} approved Toukh Hospital staff records to multi-sheet .xlsx (ALL STAFF + ICU1/ICU2/ICU3/CCU/NICU).`,
      });
      setFeedback({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم تصدير ${count} سجل معتمد إلى شيت Excel بنجاح.`
            : `Exported ${count} approved records into 6-sheet Excel workbook.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_APPROVED_RECORDS') {
        setFeedback({ type: 'err', text: t.noApprovedExportErr });
      } else {
        setFeedback({ type: 'err', text: String(err) });
      }
    }
  }

  async function handleExportAllXlsx() {
    setFeedback(null);
    try {
      const count = exportAllRosterToXlsx(registrations);
      await logAuditEvent({
        action: 'EXPORT_XLSX',
        targetRegistrationId: 'EXPORT-XLSX-ALL',
        targetName: `${count} Total Staff`,
        details: `Exported all ${count} Toukh Hospital submissions to multi-sheet review .xlsx (ALL STAFF + ICU1/ICU2/ICU3/CCU/NICU).`,
      });
      setFeedback({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم تصدير ${count} سجل إلى شيت Excel للمراجعة بنجاح.`
            : `Exported all ${count} submissions into 6-sheet review Excel workbook.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_RECORDS') {
        setFeedback({ type: 'err', text: t.noRecordsExportErr });
      } else {
        setFeedback({ type: 'err', text: String(err) });
      }
    }
  }

  async function handleExportCsv() {
    setFeedback(null);
    try {
      const count = exportApprovedToCsv(registrations, csvDept);
      await logAuditEvent({
        action: 'EXPORT_CSV',
        targetRegistrationId: `EXPORT-CSV-${csvDept}`,
        targetName: `${count} Approved Staff`,
        details: `Exported ${count} approved records (${csvDept}) to UTF-8 CSV.`,
      });
      setFeedback({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تم تصدير ${count} سجل معتمد إلى ملف CSV بنجاح.`
            : `Exported ${count} approved records (${csvDept}) to CSV.`,
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'NO_APPROVED_RECORDS') {
        setFeedback({ type: 'err', text: t.noApprovedExportErr });
      } else {
        setFeedback({ type: 'err', text: String(err) });
      }
    }
  }

  async function handleSheetsSync() {
    setFeedback(null);
    if (approvedRecords.length === 0) {
      setFeedback({ type: 'err', text: t.noApprovedExportErr });
      return;
    }

    setIsSyncing(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Missing auth token');

      const res = await fetch('/api/sheets/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          records: approvedRecords.map((r) => ({
            registrationId: r.registrationId,
            fullName: r.fullName,
            nationalId: r.nationalId,
            phone: r.phone,
            jobTitle: r.jobTitle,
            staffCategory: r.staffCategory,
            department: r.department,
            hospital: r.hospital,
            registrationDate: formatRegistrationDate(r.createdAt),
            approvalStatus: r.approvalStatus,
            accountCreationStatus: r.accountCreationStatus,
          })),
        }),
      });

      const json = (await res.json()) as { ok?: boolean; syncedCount?: number; error?: string };
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      await logAuditEvent({
        action: 'SHEETS_SYNC',
        targetRegistrationId: 'GOOGLE-SHEETS',
        targetName: `${json.syncedCount || approvedRecords.length} Approved Staff`,
        details: `Synced ${json.syncedCount || approvedRecords.length} approved records to private Google Sheets via Apps Script.`,
      });

      setFeedback({
        type: 'ok',
        text:
          lang === 'ar'
            ? `تمت مزامنة ${json.syncedCount} سجل معتمد مع Google Sheets بنجاح.`
            : `Synced ${json.syncedCount} approved records to private Google Sheets.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sheets sync failed',
      });
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE_GS);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // ignore
    }
  }

  function handleDownloadScript() {
    const blob = new Blob([APPS_SCRIPT_CODE_GS], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Code.gs';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`border rounded-lg px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Export Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-teal-800">
              <FileSpreadsheet className="w-5 h-5" />
              <h3 className="text-base font-semibold text-slate-900">{t.exportXlsxTitle}</h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t.exportXlsxDesc}</p>
            <div className="text-xs font-mono-tabular text-slate-500 pt-1">
              ALL STAFF · ICU1 · ICU2 · ICU3 · CCU · NICU ({approvedRecords.length})
            </div>
          </div>
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleExportXlsx}
              className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{t.exportXlsxBtn}</span>
            </button>
            <button
              type="button"
              onClick={handleExportAllXlsx}
              title={t.exportAllExcelDesc}
              className="w-full min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{t.exportAllExcelBtn} ({registrations.length})</span>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-slate-800">
              <Download className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">{t.exportCsvTitle}</h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t.exportCsvDesc}</p>
            <div className="pt-1">
              <select
                value={csvDept}
                onChange={(e) => setCsvDept(e.target.value as DepartmentCode | 'ALL')}
                className="w-full min-h-[40px] px-3 py-1.5 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              >
                <option value="ALL">{t.filterAllDepts}</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>{t.exportCsvBtn}</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-slate-800">
              <FileText className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">{t.handoverReportTitle}</h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{t.handoverReportDesc}</p>
            <div className="text-xs font-mono-tabular text-slate-500 pt-1">
              HOLOUL HOSPITAL OPS · {approvedRecords.length} Approved
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenHandoverReport}
            className="w-full min-h-[44px] px-4 py-2.5 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg flex items-center justify-center gap-2 transition-colors"
          >
            <FileText className="w-4 h-4" />
            <span>{t.handoverReportBtn}</span>
          </button>
        </div>
      </div>

      {/* Private Google Apps Script & Google Sheets Backend */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">{t.sheetsIntegrationTitle}</h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-600">{t.sheetsIntegrationDesc}</p>
            <p className="text-xs font-medium text-slate-700 pt-1">
              {sheetsStatus.checked
                ? sheetsStatus.configured
                  ? t.sheetsConfigured
                  : t.sheetsNotConfigured
                : '...'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSheetsSync}
            disabled={isSyncing || !sheetsStatus.configured}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-600 rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{t.sheetsSyncBtn}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            Google Apps Script Backend (<span className="font-mono-tabular">Code.gs</span>) — Creates{' '}
            <span className="font-mono-tabular">ALL STAFF, ICU1, ICU2, ICU3, CCU, NICU, AUDIT LOG</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyScript}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              {copiedScript ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{t.copyAppsScriptBtn}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadScript}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.downloadAppsScriptBtn}</span>
            </button>
          </div>
        </div>

        <pre
          dir="ltr"
          className="bg-slate-900 text-slate-100 rounded-lg p-4 text-xs font-mono-tabular overflow-x-auto max-h-72 leading-relaxed"
        >
          <code>{APPS_SCRIPT_CODE_GS}</code>
        </pre>
      </div>
    </div>
  );
}
