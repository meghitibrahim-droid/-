export const SCHOOL_ID = 'boukhebza_mechri' as const;
export const BOOTSTRAPPED_ADMIN_EMAIL = 'meghitibrahim@gmail.com' as const;

export type MiddleLevel = '1AM' | '2AM' | '3AM' | '4AM';
export type YearLabel = 'أولى' | 'ثانية' | 'ثالثة' | 'رابعة';
export type StudentGender = 'ذكر' | 'أنثى';
export type YesNoArabic = 'نعم' | 'لا';
export type SchoolingSystem = 'خارجي' | 'نصف داخلي' | 'داخلي';
export type AbsenceSession = 'morning' | 'afternoon' | 'full_day';
export type AbsenceType = 'absence' | 'late';
export type AbsenceStatus = 'unjustified' | 'justified';
export type NotificationChannel = 'none' | 'print' | 'whatsapp' | 'sms' | 'call';
export type NoticeSeverity = 'first_notice' | 'warning' | 'summons' | 'struck_off';
export type EnrollmentStatus = 'active' | 'struck_off';
export type AbsenceEscalationStage = 'normal' | NoticeSeverity;
export type StaffRole = 'director' | 'supervisor' | 'counselor';

export const ABSENCE_ESCALATION_DAYS = {
  FIRST_NOTICE: 3,
  FIRST_NOTICE_SEND_DAY: 4,
  SECOND_NOTICE: 7,
  REGISTERED_WARNING: 14,
  STRUCK_OFF: 32,
} as const;
export type CheckinMethod =
  | 'barcode'
  | 'biometric_sensor'
  | 'biometric_device'
  | 'biometric_import'
  | 'face_recognition'
  | 'manual';

export type GradeColumnKey =
  | 'term1Average'
  | 'term2Average'
  | 'term3Average'
  | 'annualAverage'
  | 'bemAverage';

export const GRADE_COLUMN_LABELS: Record<GradeColumnKey, string> = {
  term1Average: 'معدل الفصل الأول',
  term2Average: 'معدل الفصل الثاني',
  term3Average: 'معدل الفصل الثالث',
  annualAverage: 'المعدل السنوي',
  bemAverage: 'معدل الشهادة (BEM)',
};

export type BemFeeStatus = '' | 'غير معني' | 'غير مدفوعة' | 'مدفوعة';
export type PortalStatus = '' | 'غير مسجل' | 'مسجل' | 'تم التحقق';
export type AwlyaaColumnKey =
  | 'parentPhone'
  | 'portalEmail'
  | 'portalPassword'
  | 'bemFeeStatus'
  | 'streamBranch'
  | 'portalStatus';

export type NotebookCodeFormat = 'barcode' | 'qr';

export const AWLYAA_PORTAL_URL = 'https://awlyaa.education.dz/login' as const;

export const BEM_FEE_STATUS_OPTIONS: Array<{ value: BemFeeStatus; label: string }> = [
  { value: '', label: 'غير محدد' },
  { value: 'غير معني', label: 'غير معني (1م - 3م)' },
  { value: 'غير مدفوعة', label: 'غير مدفوعة' },
  { value: 'مدفوعة', label: 'مدفوعة' },
];

export const PORTAL_STATUS_OPTIONS: Array<{ value: PortalStatus; label: string }> = [
  { value: '', label: 'غير محدد' },
  { value: 'غير مسجل', label: 'غير مسجل' },
  { value: 'مسجل', label: 'مسجل في الموقع' },
  { value: 'تم التحقق', label: 'تم التحقق والتفعيل' },
];

export const STREAM_BRANCH_SUGGESTIONS = [
  'تعليم متوسط عام',
  'جذع مشترك علوم وتكنولوجيا',
  'جذع مشترك آداب',
  'تكوين مهني / تمهين',
] as const;

export const LEVEL_LABELS: Record<MiddleLevel, string> = {
  '1AM': 'الأولى متوسط',
  '2AM': 'الثانية متوسط',
  '3AM': 'الثالثة متوسط',
  '4AM': 'الرابعة متوسط',
};

export const LEVEL_TO_YEAR_LABEL: Record<MiddleLevel, YearLabel> = {
  '1AM': 'أولى',
  '2AM': 'ثانية',
  '3AM': 'ثالثة',
  '4AM': 'رابعة',
};

export const YEAR_LABEL_TO_LEVEL: Record<YearLabel, MiddleLevel> = {
  'أولى': '1AM',
  'ثانية': '2AM',
  'ثالثة': '3AM',
  'رابعة': '4AM',
};

export const LEVEL_SHORT_PREFIX: Record<MiddleLevel, string> = {
  '1AM': '1م',
  '2AM': '2م',
  '3AM': '3م',
  '4AM': '4م',
};

export const DEFAULT_CLASSES_BY_LEVEL: Record<MiddleLevel, string[]> = {
  '1AM': ['1م1', '1م2', '1م3', '1م4', '1م5', '1م6', '1م7', '1م8', '1م9', '1م10'],
  '2AM': ['2م1', '2م2', '2م3', '2م4', '2م5', '2م6', '2م7'],
  '3AM': ['3م1', '3م2', '3م3', '3م4', '3م5'],
  '4AM': ['4م1', '4م2', '4م3', '4م4', '4م5'],
};

export const SESSION_LABELS: Record<AbsenceSession, string> = {
  morning: 'الفترة الصباحية',
  afternoon: 'الفترة المسائية',
  full_day: 'طوال اليوم',
};

export const TYPE_LABELS: Record<AbsenceType, string> = {
  absence: 'غياب',
  late: 'تأخر',
};

export const STATUS_LABELS: Record<AbsenceStatus, string> = {
  unjustified: 'غير مبرر',
  justified: 'مبرر',
};

export const CHANNEL_LABELS: Record<Exclude<NotificationChannel, 'none'>, string> = {
  print: 'إشعار ورقي مطبوع',
  whatsapp: 'واتساب',
  sms: 'رسالة نصية',
  call: 'مكالمة هاتفية',
};

export const NOTICE_TYPE_LABELS: Record<NoticeSeverity, string> = {
  first_notice: 'الإشعار الأول (3 أيام غياب - يُرسل في اليوم الرابع)',
  warning: 'الإشعار الثاني (أسبوع غياب - 7 أيام)',
  summons: 'إعذار مضمون (الأسبوع الثاني - 14 يوماً)',
  struck_off: 'قرار الشطب من القوائم الرسمية (32 يوماً فأكثر)',
};

export const NOTICE_TYPE_SHORT_LABELS: Record<NoticeSeverity, string> = {
  first_notice: 'الإشعار الأول',
  warning: 'الإشعار الثاني',
  summons: 'إعذار مضمون',
  struck_off: 'شطب رسمي',
};

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  director: 'مدير / ناظر (إدارة عليا)',
  supervisor: 'مستشار / مشرف تربية (متابعة وغيابات)',
  counselor: 'توجيه وإرشاد / أستاذ / مساعد',
};

export interface AlgerianEducationRank {
  id: string;
  title: string;
  category: string;
  corps: string;
  defaultRole: StaffRole;
}

export const ALGERIAN_EDUCATION_CORPS = [
  'موظفو إدارة مؤسسات التربية والتعليم',
  'مستشارو التربية',
  'مشرفو ومساعدو التربية',
  'التوجيه والإرشاد المدرسي والمهني',
  'موظفو التعليم (الأساتذة)',
  'المصالح الاقتصادية (المقتصدون)',
  'المخابر والتغذية المدرسية',
  'موظفو التفتيش',
] as const;

export const ALGERIAN_EDUCATION_RANKS: AlgerianEducationRank[] = [
  // 1. إدارة مؤسسات التربية والتعليم
  { id: 'mudir_thanawiya_momtaz', title: 'مدير ثانوية ممتاز', category: 'الصنف 17', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'mudir_thanawiya_raissi', title: 'مدير ثانوية رئيسي', category: 'الصنف 16 (مكرر) / قسم 1', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'mudir_thanawiya', title: 'مدير ثانوية', category: 'الصنف 16', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'mudir_mutawassita_raissi', title: 'مدير متوسطة رئيسي', category: 'الصنف 16', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'mudir_mutawassita', title: 'مدير متوسطة', category: 'الصنف 15', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'mudir_ibtidaiya_raissi', title: 'مدير مدرسة ابتدائية رئيسي', category: 'الصنف 15', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'mudir_ibtidaiya', title: 'مدير مدرسة ابتدائية', category: 'الصنف 14', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'nadhir_thanawiya', title: 'ناظر ثانوية', category: 'الصنف 14', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'nadhir_mutawassita', title: 'ناظر متوسطة', category: 'الصنف 14 / الصنف 13', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },
  { id: 'moussaid_mudir_ibtidaiya', title: 'مساعد مدير مدرسة ابتدائية', category: 'الصنف 12', corps: 'موظفو إدارة مؤسسات التربية والتعليم', defaultRole: 'director' },

  // 2. مستشارو التربية
  { id: 'mustashar_mohallel', title: 'مستشار محلل للتربية', category: 'الصنف 16', corps: 'مستشارو التربية', defaultRole: 'supervisor' },
  { id: 'mustashar_rais_tarbiya', title: 'مستشار رئيس للتربية', category: 'الصنف 15', corps: 'مستشارو التربية', defaultRole: 'supervisor' },
  { id: 'mustashar_raissi_tarbiya', title: 'مستشار رئيسي للتربية', category: 'الصنف 14', corps: 'مستشارو التربية', defaultRole: 'supervisor' },
  { id: 'mustashar_tarbiya', title: 'مستشار التربية', category: 'الصنف 13', corps: 'مستشارو التربية', defaultRole: 'supervisor' },

  // 3. مشرفو ومساعدو التربية
  { id: 'mushrif_aam', title: 'مشرف عام للتربية', category: 'الصنف 14', corps: 'مشرفو ومساعدو التربية', defaultRole: 'supervisor' },
  { id: 'mushrif_rais_tarbiya', title: 'مشرف رئيس للتربية', category: 'الصنف 13', corps: 'مشرفو ومساعدو التربية', defaultRole: 'supervisor' },
  { id: 'mushrif_raissi_tarbiya', title: 'مشرف رئيسي للتربية', category: 'الصنف 12', corps: 'مشرفو ومساعدو التربية', defaultRole: 'supervisor' },
  { id: 'mushrif_tarbiya', title: 'مشرف للتربية', category: 'الصنف 11', corps: 'مشرفو ومساعدو التربية', defaultRole: 'supervisor' },
  { id: 'moussaid_raissi_tarbiya', title: 'مساعد رئيسي للتربية', category: 'الصنف 8', corps: 'مشرفو ومساعدو التربية', defaultRole: 'counselor' },
  { id: 'moussaid_tarbiya', title: 'مساعد التربية', category: 'الصنف 7', corps: 'مشرفو ومساعدو التربية', defaultRole: 'counselor' },

  // 4. التوجيه والإرشاد المدرسي والمهني
  { id: 'mustashar_tawjih_rais', title: 'مستشار رئيس للتوجيه والإرشاد المدرسي والمهني', category: 'الصنف 15', corps: 'التوجيه والإرشاد المدرسي والمهني', defaultRole: 'counselor' },
  { id: 'mustashar_tawjih_mohallel', title: 'مستشار محلل للتوجيه والإرشاد المدرسي والمهني', category: 'الصنف 14', corps: 'التوجيه والإرشاد المدرسي والمهني', defaultRole: 'counselor' },
  { id: 'mustashar_tawjih_raissi', title: 'مستشار رئيسي للتوجيه والإرشاد المدرسي والمهني', category: 'الصنف 13', corps: 'التوجيه والإرشاد المدرسي والمهني', defaultRole: 'counselor' },
  { id: 'mustashar_tawjih', title: 'مستشار التوجيه والإرشاد المدرسي والمهني', category: 'الصنف 12', corps: 'التوجيه والإرشاد المدرسي والمهني', defaultRole: 'counselor' },

  // 5. موظفو التعليم (الأساتذة)
  { id: 'ostadh_momayaz_thanawi', title: 'أستاذ مميز في التعليم الثانوي', category: 'الصنف 17', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_mukawwin_thanawi', title: 'أستاذ مكون في التعليم الثانوي', category: 'الصنف 16', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_raissi_thanawi', title: 'أستاذ رئيسي في التعليم الثانوي', category: 'الصنف 14', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_thanawi', title: 'أستاذ التعليم الثانوي', category: 'الصنف 13', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_momayaz_mutawassit', title: 'أستاذ مميز في التعليم المتوسط', category: 'الصنف 16', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_mukawwin_mutawassit', title: 'أستاذ مكون في التعليم المتوسط', category: 'الصنف 15', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_raissi_mutawassit', title: 'أستاذ رئيسي في التعليم المتوسط', category: 'الصنف 13', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_mutawassit', title: 'أستاذ التعليم المتوسط', category: 'الصنف 12', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_momayaz_ibtidai', title: 'أستاذ مميز في المدرسة الابتدائية', category: 'الصنف 15', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_mukawwin_ibtidai', title: 'أستاذ مكون في المدرسة الابتدائية', category: 'الصنف 14', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_raissi_ibtidai', title: 'أستاذ رئيسي في المدرسة الابتدائية', category: 'الصنف 12', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_ibtidai_2', title: 'أستاذ المدرسة الابتدائية قسم ثانٍ', category: 'الصنف 12', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },
  { id: 'ostadh_ibtidai_1', title: 'أستاذ المدرسة الابتدائية قسم أول', category: 'الصنف 11', corps: 'موظفو التعليم (الأساتذة)', defaultRole: 'counselor' },

  // 6. المصالح الاقتصادية (المقتصدون)
  { id: 'muqtasid_raissi', title: 'مقتصد رئيسي', category: 'الصنف 14', corps: 'المصالح الاقتصادية (المقتصدون)', defaultRole: 'supervisor' },
  { id: 'muqtasid', title: 'مقتصد', category: 'الصنف 13', corps: 'المصالح الاقتصادية (المقتصدون)', defaultRole: 'supervisor' },
  { id: 'naib_muqtasid_mussayir', title: 'نائب مقتصد مسير', category: 'الصنف 11', corps: 'المصالح الاقتصادية (المقتصدون)', defaultRole: 'counselor' },
  { id: 'naib_muqtasid', title: 'نائب مقتصد', category: 'الصنف 10', corps: 'المصالح الاقتصادية (المقتصدون)', defaultRole: 'counselor' },
  { id: 'moussaid_raissi_masalih', title: 'مساعد رئيسي للمصالح الاقتصادية', category: 'الصنف 8', corps: 'المصالح الاقتصادية (المقتصدون)', defaultRole: 'counselor' },
  { id: 'moussaid_masalih', title: 'مساعد المصالح الاقتصادية', category: 'الصنف 7', corps: 'المصالح الاقتصادية (المقتصدون)', defaultRole: 'counselor' },

  // 7. المخابر والتغذية المدرسية
  { id: 'mustashar_taghdiya', title: 'مستشار التغذية المدرسية', category: 'الصنف 11', corps: 'المخابر والتغذية المدرسية', defaultRole: 'counselor' },
  { id: 'mulhaq_raissi_makhbar', title: 'ملحق رئيسي بالمخبر', category: 'الصنف 10', corps: 'المخابر والتغذية المدرسية', defaultRole: 'counselor' },
  { id: 'mulhaq_makhbar', title: 'ملحق بالمخبر', category: 'الصنف 8', corps: 'المخابر والتغذية المدرسية', defaultRole: 'counselor' },
  { id: 'aoun_tiqni_makhbar', title: 'عون تقني للمخبر', category: 'الصنف 7', corps: 'المخابر والتغذية المدرسية', defaultRole: 'counselor' },

  // 8. موظفو التفتيش
  { id: 'mufattish_tarbiya_wataniya', title: 'مفتش التربية الوطنية', category: 'خارج الصنف / الصنف 17+', corps: 'موظفو التفتيش', defaultRole: 'director' },
  { id: 'mufattish_mutawassit', title: 'مفتش التعليم المتوسط (مواد / إدارة)', category: 'الصنف 16', corps: 'موظفو التفتيش', defaultRole: 'director' },
  { id: 'mufattish_tawjih', title: 'مفتش التوجيه والإرشاد المدرسي والمهني', category: 'الصنف 16', corps: 'موظفو التفتيش', defaultRole: 'director' },
  { id: 'mufattish_ibtidai', title: 'مفتش التعليم الابتدائي (مواد / إدارة / تغذية)', category: 'الصنف 15', corps: 'موظفو التفتيش', defaultRole: 'director' },
];

export const CHECKIN_METHOD_LABELS: Record<CheckinMethod, string> = {
  barcode: 'كود بار',
  biometric_sensor: 'بصمة (WebAuthn)',
  biometric_device: 'قارئ البصمة',
  biometric_import: 'سجل جهاز البصمة',
  face_recognition: 'التعرف على الوجه',
  manual: 'يدوي',
};

// Validation boundaries synced verbatim with firebase-blueprint.json
export const FIELD_LIMITS = {
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 100,
  SHORT_NAME_MAX: 60,
  CLASS_NAME_MIN: 2,
  CLASS_NAME_MAX: 30,
  BARCODE_MIN: 4,
  BARCODE_MAX: 32,
  BARCODE_PATTERN: /^[A-Z0-9-]+$/,
  PHONE_MIN: 8,
  PHONE_MAX: 20,
  PHONE_PATTERN: /^[0-9+\s-]+$/,
  PHOTO_MAX: 45000,
  BIOMETRIC_ID_MAX: 32,
  BIOMETRIC_ID_PATTERN: /^[A-Za-z0-9_-]+$/,
  BIOMETRIC_CRED_MAX: 512,
  FACE_DESC_MAX: 1600,
  GRADE_MAX_LENGTH: 6,
  GRADE_PATTERN: /^(20(\.0{1,2})?|[0-1]?[0-9](\.[0-9]{1,2})?)$/,
  PORTAL_EMAIL_MAX: 160,
  PORTAL_EMAIL_PATTERN: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PORTAL_PASSWORD_MAX: 100,
  STREAM_BRANCH_MAX: 80,
  SOURCE_LABEL_MAX: 100,
  RANK_TITLE_MAX: 100,
  CATEGORY_CODE_MAX: 40,
  PASSWORD_HASH_MAX: 200,
  PASSWORD_HASH_PATTERN: /^$|^[a-f0-9]{32}:[a-f0-9]{64}$/,
  NOTES_MAX: 300,
  REASON_MAX: 300,
  MESSAGE_MIN: 5,
  MESSAGE_MAX: 1000,
  SCHOOL_NAME_MAX: 120,
  MUNICIPALITY_MAX: 100,
  WILAYA_MAX: 80,
  ACADEMIC_YEAR_MAX: 20,
} as const;

export interface SchoolSettings {
  schoolId: typeof SCHOOL_ID;
  schoolName: string;
  municipality: string;
  wilaya: string;
  academicYear: string;
  directorName: string;
  seededDemo: boolean;
  appPasswordHash?: string;
  awlyaaPasswordHash?: string;
  auditPasswordHash?: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface StaffMember {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  rankTitle?: string;
  categoryCode?: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Student {
  id: string;
  schoolId: typeof SCHOOL_ID;
  nationalId: string; // رقم التعريف
  lastName: string; // اللقب
  firstName: string; // الاسم
  fullName: string;
  gender: StudentGender; // الجنس
  birthDate: string; // تاريخ الازدياد
  bornByJudgment: YesNoArabic; // مولود بحكم
  birthCertType: string; // عقد الميلاد
  birthRegYear: string; // سنة التسجيل في سجل الولادات
  birthCertNumber: string; // رقم عقد الميلاد
  birthPlace: string; // مكان الازدياد
  yearLabel: YearLabel; // السنة
  sectionNumber: string; // القسم (رقم)
  level: MiddleLevel;
  className: string;
  schoolingSystem: SchoolingSystem; // نظام التمدرس
  enrollmentNumber: string; // رقم القيد
  registrationDate: string; // تاريخ التسجيل
  barcode: string;
  parentName: string;
  parentPhone: string;
  photoUrl: string;
  biometricId: string;
  biometricCredentialId: string;
  faceDescriptor: string;
  term1Average: string;
  term2Average: string;
  term3Average: string;
  annualAverage: string;
  bemAverage: string;
  portalEmail: string;
  portalPassword: string;
  bemFeeStatus: BemFeeStatus;
  streamBranch: string;
  portalStatus: PortalStatus;
  notes: string;
  absenceCount: number;
  lateCount: number;
  enrollmentStatus?: EnrollmentStatus;
  struckOffDate?: string;
  struckOffReason?: string;
  createdBy: string;
  syncedToCloud?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OfficialStudentJsonRow {
  id: string;
  nationalId: string;
  lastName: string;
  firstName: string;
  fullName: string;
  gender: StudentGender;
  birthDate: string;
  bornByJudgment: YesNoArabic;
  birthCertType: string;
  birthRegYear: string;
  birthCertNumber: string;
  birthPlace: string;
  yearLabel: YearLabel;
  sectionNumber: string;
  level: MiddleLevel;
  className: string;
  schoolingSystem: SchoolingSystem;
  enrollmentNumber: string;
  registrationDate: string;
  barcode: string;
  term1Average?: string;
}

export interface AttendanceCheckin {
  id: string;
  schoolId: typeof SCHOOL_ID;
  date: string; // YYYY-MM-DD
  session: AbsenceSession;
  studentId: string;
  studentName: string;
  className: string;
  level: MiddleLevel;
  barcode: string;
  method?: CheckinMethod;
  scannedBy: string;
  scannedAt?: unknown;
}

export interface AbsenceRecord {
  id: string;
  schoolId: typeof SCHOOL_ID;
  studentId: string;
  studentName: string;
  className: string;
  barcode: string;
  parentName: string;
  parentPhone: string;
  date: string; // YYYY-MM-DD
  session: AbsenceSession;
  type: AbsenceType;
  status: AbsenceStatus;
  reason: string;
  notified: boolean;
  notifiedChannel: NotificationChannel;
  recordedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ParentNotification {
  id: string;
  schoolId: typeof SCHOOL_ID;
  absenceId: string;
  studentId: string;
  studentName: string;
  className: string;
  parentName: string;
  parentPhone: string;
  channel: Exclude<NotificationChannel, 'none'>;
  noticeType: NoticeSeverity;
  message: string;
  sentBy: string;
  createdAt?: unknown;
}

export interface AwlyaaExternalAccount {
  id: string;
  schoolId: typeof SCHOOL_ID;
  nationalId: string;
  lastName: string;
  firstName: string;
  fullName: string;
  birthDate: string;
  className: string;
  parentPhone: string;
  portalEmail: string;
  portalPassword: string;
  bemFeeStatus: BemFeeStatus;
  streamBranch: string;
  portalStatus: PortalStatus;
  sourceLabel: string;
  notes: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AwlyaaSlipItem {
  id: string;
  fullName: string;
  lastName: string;
  firstName: string;
  className: string;
  birthDate: string;
  nationalId: string;
  portalEmail: string;
  portalPassword: string;
  bemFeeStatus: BemFeeStatus;
  streamBranch: string;
  portalStatus: PortalStatus;
  isExternal?: boolean;
}

export type TermKey = 'term1' | 'term2' | 'term3';

export const TERM_KEY_LABELS: Record<TermKey, string> = {
  term1: 'الفصل الأول',
  term2: 'الفصل الثاني',
  term3: 'الفصل الثالث',
};

export type SubjectKey =
  | 'arabic'
  | 'math'
  | 'french'
  | 'english'
  | 'sciences'
  | 'physics'
  | 'history_geo'
  | 'islamic'
  | 'civic'
  | 'info'
  | 'art'
  | 'music'
  | 'sport'
  | 'amazigh';

export interface SubjectDefinition {
  key: SubjectKey;
  label: string;
  shortLabel: string;
  coefficients: Record<MiddleLevel, number>;
  optional?: boolean;
}

export const MIDDLE_SCHOOL_SUBJECTS: SubjectDefinition[] = [
  { key: 'arabic', label: 'اللغة العربية', shortLabel: 'عربية', coefficients: { '1AM': 2, '2AM': 3, '3AM': 3, '4AM': 5 } },
  { key: 'math', label: 'الرياضيات', shortLabel: 'رياضيات', coefficients: { '1AM': 2, '2AM': 3, '3AM': 3, '4AM': 4 } },
  { key: 'french', label: 'اللغة الفرنسية', shortLabel: 'فرنسية', coefficients: { '1AM': 1, '2AM': 2, '3AM': 2, '4AM': 3 } },
  { key: 'english', label: 'اللغة الإنجليزية', shortLabel: 'إنجليزية', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 2 } },
  { key: 'sciences', label: 'علوم الطبيعة والحياة', shortLabel: 'علوم ط', coefficients: { '1AM': 1, '2AM': 2, '3AM': 2, '4AM': 2 } },
  { key: 'physics', label: 'العلوم الفيزيائية والتكنولوجيا', shortLabel: 'فيزياء', coefficients: { '1AM': 1, '2AM': 2, '3AM': 2, '4AM': 2 } },
  { key: 'history_geo', label: 'التاريخ والجغرافيا', shortLabel: 'تاريخ وجغ', coefficients: { '1AM': 2, '2AM': 2, '3AM': 2, '4AM': 3 } },
  { key: 'islamic', label: 'التربية الإسلامية', shortLabel: 'إسلامية', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 1 } },
  { key: 'civic', label: 'التربية المدنية', shortLabel: 'مدنية', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 1 } },
  { key: 'sport', label: 'التربية البدنية والرياضية', shortLabel: 'ت. بدنية', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 1 } },
  { key: 'info', label: 'الإعلام الآلي', shortLabel: 'إعلام آلي', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 1 }, optional: true },
  { key: 'art', label: 'التربية التشكيلية', shortLabel: 'تشكيلية', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 1 }, optional: true },
  { key: 'music', label: 'التربية الموسيقية', shortLabel: 'موسيقية', coefficients: { '1AM': 1, '2AM': 1, '3AM': 1, '4AM': 1 }, optional: true },
  { key: 'amazigh', label: 'اللغة الأمازيغية', shortLabel: 'أمازيغية', coefficients: { '1AM': 2, '2AM': 2, '3AM': 2, '4AM': 2 }, optional: true },
];

export const SUBJECT_KEYS: SubjectKey[] = MIDDLE_SCHOOL_SUBJECTS.map((s) => s.key);

export type SubjectScoresMap = Partial<Record<SubjectKey, string>>;

export interface SubjectGradeRecord {
  id: string;
  schoolId: typeof SCHOOL_ID;
  studentId: string;
  nationalId: string;
  className: string;
  level: MiddleLevel;
  term: TermKey;
  scores: SubjectScoresMap;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassAnalysisSummary {
  className: string;
  level: MiddleLevel;
  totalStudents: number;
  evaluatedCount: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  passCount: number;
  passRate: number | null;
  failCount: number;
  excellenceCount: number;
  strugglingCount: number;
  stdDev: number | null;
}

export interface SubjectAnalysisSummary {
  subject: SubjectDefinition;
  evaluatedCount: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  passCount: number;
  passRate: number | null;
  failCount: number;
  excellenceCount: number;
  strugglingCount: number;
  stdDev: number | null;
}

export interface ResultsAnalysisPrintPayload {
  title: string;
  subtitle: string;
  termLabel: string;
  scopeLabel: string;
  kpis: {
    totalStudents: number;
    evaluatedCount: number;
    overallAverage: number | null;
    highest: number | null;
    lowest: number | null;
    passCount: number;
    passRate: number | null;
    excellenceCount: number;
    strugglingCount: number;
  };
  classes: ClassAnalysisSummary[];
  subjects: SubjectAnalysisSummary[];
  students: Array<{
    rank: number;
    fullName: string;
    className: string;
    nationalId: string;
    scoreLabel: string;
    scoreValue: number | null;
    subjectAverage: number | null;
    absenceCount: number;
    appreciation: string;
  }>;
}

export const DEFAULT_SCHOOL_SETTINGS: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'> = {
  schoolId: SCHOOL_ID,
  schoolName: 'متوسطة بوخبزة المشري',
  municipality: 'سيدي امحمد بن عودة',
  wilaya: 'غليزان',
  academicYear: '2026 / 2027',
  directorName: 'إدارة المتوسطة',
  seededDemo: false,
};

export type ActivityActionType =
  | 'login'
  | 'logout'
  | 'tab_open'
  | 'unlock_gate'
  | 'student_action'
  | 'attendance_scan'
  | 'absence_action'
  | 'notification_send'
  | 'grades_save'
  | 'grades_import'
  | 'awlyaa_action'
  | 'settings_update'
  | 'passcode_change'
  | 'audit_open'
  | 'audit_export'
  | 'audit_delete'
  | 'print_export'
  | 'year_action'
  | 'other';

export const ACTIVITY_ACTION_LABELS: Record<ActivityActionType, string> = {
  login: 'دخول الجلسة',
  logout: 'تسجيل الخروج',
  tab_open: 'تصفح قسم',
  unlock_gate: 'فتح قفل حماية',
  student_action: 'إدارة التلاميذ',
  attendance_scan: 'تسجيل حضور',
  absence_action: 'تسجيل / تعديل غياب',
  notification_send: 'إشعار ولي أمر',
  grades_save: 'حفظ نقاط / معدلات',
  grades_import: 'استيراد / مزامنة نتائج',
  awlyaa_action: 'فضاء الأولياء',
  settings_update: 'تحديث الإعدادات',
  passcode_change: 'تغيير رقم سري',
  audit_open: 'فتح السجل السري',
  audit_export: 'تصدير السجل',
  audit_delete: 'حذف من السجل',
  print_export: 'طباعة / تصدير تقرير',
  year_action: 'إدارة السنوات والأرشيف',
  other: 'عملية أخرى',
};

export interface ActivityLogRecord {
  id: string;
  schoolId: typeof SCHOOL_ID;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: 'admin' | 'director' | 'supervisor' | 'counselor';
  action: ActivityActionType;
  section: string;
  details: string;
  ipAddress: string;
  deviceInfo: string;
  localTimestamp: string;
  source?: 'cloud' | 'local';
  createdAt?: unknown;
}

export type AcademicYearStatus = 'active' | 'archived' | 'upcoming';

export const ACADEMIC_YEAR_STATUS_LABELS: Record<AcademicYearStatus, string> = {
  active: 'سنة حالية نشطة',
  archived: 'أرشيف محفوظ (قديمة)',
  upcoming: 'سنة جديدة / قادمة',
};

export type AcademicYearChunkSection =
  | 'students'
  | 'checkins'
  | 'absences'
  | 'notifications'
  | 'awlyaaAccounts'
  | 'subjectGrades';

export const ARCHIVE_SECTIONS: AcademicYearChunkSection[] = [
  'students',
  'checkins',
  'absences',
  'notifications',
  'awlyaaAccounts',
  'subjectGrades',
];

export interface AcademicYearRecord {
  id: string;
  schoolId: typeof SCHOOL_ID;
  yearLabel: string;
  startYear: number;
  endYear: number;
  status: AcademicYearStatus;
  isCurrent: boolean;
  notes: string;
  studentCount: number;
  checkinCount: number;
  absenceCount: number;
  notificationCount: number;
  subjectGradesCount: number;
  awlyaaCount: number;
  lastSnapshotAt: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AcademicYearArchiveData {
  yearId: string;
  yearLabel: string;
  savedAt: string;
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  notifications: ParentNotification[];
  awlyaaAccounts: AwlyaaExternalAccount[];
  subjectGrades: SubjectGradeRecord[];
}


