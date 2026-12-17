import { useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, Printer, AlertCircle, RotateCcw } from 'lucide-react';
import {
  DEPARTMENTS,
  STAFF_CATEGORIES,
  type DepartmentCode,
  type Language,
  type StaffCategory,
} from '../types';
import { getTranslations } from '../i18n';
import { submitPublicRegistration } from '../services/registrationService';
import {
  normalizeDigits,
  validateEgyptianNationalId,
  validateEgyptianPhone,
} from '../utils/validation';

interface PublicRegistrationViewProps {
  lang: Language;
}

interface SubmittedReceipt {
  registrationId: string;
  fullName: string;
  department: DepartmentCode;
  staffCategory: StaffCategory;
  jobTitle: string;
}

export function PublicRegistrationView({ lang }: PublicRegistrationViewProps) {
  const t = getTranslations(lang);

  const [fullName, setFullName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [staffCategory, setStaffCategory] = useState<StaffCategory>('Doctor');
  const [department, setDepartment] = useState<DepartmentCode>('ICU1');
  const [jobTitle, setJobTitle] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<SubmittedReceipt | null>(null);
  const [copied, setCopied] = useState(false);

  const normalizedNidCount = normalizeDigits(nationalId).length;

  function validateForm(): boolean {
    const errors: Record<string, string> = {};

    if (fullName.trim().length < 5) {
      errors.fullName = t.errFullName;
    }

    const nidRes = validateEgyptianNationalId(nationalId);
    if (!nidRes.valid) {
      if (nidRes.errorCode === 'REQUIRED') errors.nationalId = t.errNidRequired;
      else if (nidRes.errorCode === 'LENGTH') errors.nationalId = t.errNidLength;
      else if (nidRes.errorCode === 'DATE') errors.nationalId = t.errNidDate;
      else errors.nationalId = t.errNidFormat;
    }

    const phoneRes = validateEgyptianPhone(phone);
    if (!phoneRes.valid) {
      errors.phone = t.errPhone;
    }

    if (jobTitle.trim().length < 2) {
      errors.jobTitle = t.errJobTitle;
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError('');
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      const result = await submitPublicRegistration({
        fullName,
        nationalId,
        phone,
        jobTitle,
        staffCategory,
        department,
      });

      setReceipt({
        registrationId: result.registrationId,
        fullName: fullName.trim(),
        department,
        staffCategory,
        jobTitle: jobTitle.trim(),
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'DUPLICATE_NATIONAL_ID') {
        setSubmitError(t.errDuplicateNid);
      } else if (code.startsWith('INVALID_NID')) {
        setFieldErrors((prev) => ({ ...prev, nationalId: t.errNidFormat }));
      } else if (code === 'INVALID_PHONE') {
        setFieldErrors((prev) => ({ ...prev, phone: t.errPhone }));
      } else if (code === 'INVALID_FULL_NAME') {
        setFieldErrors((prev) => ({ ...prev, fullName: t.errFullName }));
      } else {
        setSubmitError(t.errGenericSubmit);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleReset() {
    setFullName('');
    setNationalId('');
    setPhone('');
    setJobTitle('');
    setFieldErrors({});
    setSubmitError('');
    setReceipt(null);
    setCopied(false);
  }

  async function handleCopyReference() {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.registrationId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  }

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <section>
          {receipt ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-xl font-bold text-slate-900">{t.successHeading}</h2>
                  <p className="text-sm text-slate-600">{t.successSubtitle}</p>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">{t.refIdLabel}</div>
                    <div
                      dir="ltr"
                      className="text-xl sm:text-2xl font-bold font-mono-tabular text-teal-800 tracking-tight mt-0.5"
                    >
                      {receipt.registrationId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyReference}
                    className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? t.copiedRefBtn : t.copyRefBtn}</span>
                  </button>
                </div>

                <div className="border-t border-slate-200 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">{t.colFullName}</span>
                    <span className="font-medium text-slate-900">{receipt.fullName}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{t.statusLabel}</span>
                    <span className="font-semibold text-amber-700">{t.pendingReviewLabel}</span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{t.colDept} · {t.colCategory}</span>
                    <span className="font-medium text-slate-900">
                      {receipt.department} · {t.categoryLabels[receipt.staffCategory]}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{t.colJobTitle}</span>
                    <span className="font-medium text-slate-900">{receipt.jobTitle}</span>
                  </div>
                </div>
              </div>

              <p className="text-sm text-slate-600 leading-relaxed">{t.nextStepsNote}</p>

              <div className="flex flex-wrap items-center gap-3 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>{t.printReceiptBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 text-sm font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg flex items-center justify-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{t.registerAnotherBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="bg-white border border-slate-200 rounded-xl p-5 sm:p-8 space-y-5"
            >
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">{t.formHeading}</h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">{t.formSubheading}</p>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="bg-red-50 border border-red-200 rounded-lg p-3.5 flex items-start gap-2.5 text-sm text-red-800"
                >
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* Full Name */}
              <div className="space-y-1.5">
                <label htmlFor="reg-fullname" className="block text-sm font-medium text-slate-800">
                  {t.fullNameLabel}
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: '' }));
                  }}
                  placeholder={t.fullNamePlaceholder}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                {fieldErrors.fullName && (
                  <p className="text-xs text-red-600">{fieldErrors.fullName}</p>
                )}
              </div>

              {/* National ID & Mobile Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="reg-nid" className="block text-sm font-medium text-slate-800">
                      {t.nationalIdLabel}
                    </label>
                    <span className="text-xs font-mono-tabular text-slate-500">
                      {normalizedNidCount}/14
                    </span>
                  </div>
                  <input
                    id="reg-nid"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    required
                    maxLength={18}
                    value={nationalId}
                    onChange={(e) => {
                      setNationalId(e.target.value);
                      if (fieldErrors.nationalId) setFieldErrors((p) => ({ ...p, nationalId: '' }));
                    }}
                    placeholder={t.nationalIdPlaceholder}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                  <p className="text-xs text-slate-500">{t.nationalIdHelp}</p>
                  {fieldErrors.nationalId && (
                    <p className="text-xs text-red-600">{fieldErrors.nationalId}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-phone" className="block text-sm font-medium text-slate-800">
                    {t.phoneLabel}
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    required
                    maxLength={16}
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
                    }}
                    placeholder={t.phonePlaceholder}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono-tabular text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                  {fieldErrors.phone && (
                    <p className="text-xs text-red-600">{fieldErrors.phone}</p>
                  )}
                </div>
              </div>

              {/* Staff Category Segmented Buttons */}
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-slate-800">
                  {t.staffCategoryLabel}
                </span>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                  {STAFF_CATEGORIES.map((cat) => {
                    const active = staffCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setStaffCategory(cat)}
                        className={`min-h-[44px] px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-teal-800 shadow-xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.categoryLabels[cat]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Department Segmented Selector */}
              <div className="space-y-1.5">
                <span className="block text-sm font-medium text-slate-800">
                  {t.departmentLabel}
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {DEPARTMENTS.map((dept) => {
                    const active = department === dept;
                    return (
                      <button
                        key={dept}
                        type="button"
                        onClick={() => setDepartment(dept)}
                        className={`min-h-[44px] px-3 py-2 text-sm font-semibold font-mono-tabular rounded-lg border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {dept}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-500">{t.departments[department]}</p>
              </div>

              {/* Job Title + Quick Fill */}
              <div className="space-y-2">
                <label htmlFor="reg-jobtitle" className="block text-sm font-medium text-slate-800">
                  {t.jobTitleLabel}
                </label>
                <input
                  id="reg-jobtitle"
                  type="text"
                  required
                  maxLength={80}
                  value={jobTitle}
                  onChange={(e) => {
                    setJobTitle(e.target.value);
                    if (fieldErrors.jobTitle) setFieldErrors((p) => ({ ...p, jobTitle: '' }));
                  }}
                  placeholder={t.jobTitlePlaceholder}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500">{t.suggestedTitlesLabel}</span>
                  {t.suggestedJobTitles[staffCategory].map((title) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => {
                        setJobTitle(title);
                        if (fieldErrors.jobTitle) setFieldErrors((p) => ({ ...p, jobTitle: '' }));
                      }}
                      className="px-2.5 py-1 text-xs text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      {title}
                    </button>
                  ))}
                </div>
                {fieldErrors.jobTitle && (
                  <p className="text-xs text-red-600">{fieldErrors.jobTitle}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[48px] px-6 py-3 text-sm sm:text-base font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:bg-teal-700/60 rounded-lg transition-colors"
              >
                {isSubmitting ? t.submittingButton : t.submitButton}
              </button>
            </form>
        )}
      </section>
    </main>
  );
}
