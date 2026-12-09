import AdvisingSummary from './AdvisingSummary';
import ActionButton from './ui/ActionButton';
import LoadingIndicator from './ui/LoadingIndicator';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { googleCalendarError } from './googleCalendarFeedback';
import { emptyNotificationFeed, mergeNotificationPage, markNotificationRead, startNotificationPolling } from './notificationFeed';
import FeedbackLayer from './ui/FeedbackLayer';
import WorkspaceOverview from './WorkspaceOverview';
import NotificationCenter, { NotificationDropdown } from './NotificationCenter';
import MyProfileView from './MyProfileView';
import StudentProfileView from './StudentProfileView';
import StudentDirectoryFilters from './StudentDirectoryFilters';
import Breadcrumbs from './ui/Breadcrumbs';
import { canAccessPage, isNormalStudent, navigationGroupsFor } from './workspaceNavigation';
import { readWorkspaceLocation, workspaceUrl } from './workspaceLocation';
import { askToConfirm, showToast } from './ui/feedback';
import Icon from './ui/Icon';
import { useLocalDraft } from './ui/useLocalDraft';
import { useChatSocket, useChatUnread } from './chatSocket';
import './App.css';
import './design.css';
import './workspace.css';
import './theme.css';
import './portalExperience.css';
import './StudentDirectory.css';
import './Notifications.css';
import AdvisorConsultations from './AdvisorConsultations';
import StudentConsultationHistory from './StudentConsultationHistory';
const ConsultationOverview = lazy(() => import('./ConsultationOverview'));


const AdvisingRequests = lazy(() => import('./AdvisingRequests'));
const SubmittedGraduationPlans = lazy(() => import('./SubmittedGraduationPlans'));
const StudentExitExamRequests = lazy(() => import('./StudentExitExamRequests'));
const StudentExaminations = lazy(() => import('./StudentExaminations'));
const MyGraduationPlan = lazy(() => import('./MyGraduationPlan'));
const PendingWorkDashboard = lazy(() => import('./PendingWorkDashboard'));
const AdminHomeDashboard = lazy(() => import('./AdminHomeDashboard'));
const AdvisorHomeDashboard = lazy(() => import('./RoleHomeDashboards').then(m => ({ default: m.AdvisorHomeDashboard })));
const FinancialRecords = lazy(() => import('./FinancialRecords'));
const ScheduleActivityHistory = lazy(() => import('./ScheduleActivityHistory'));
const RecordsHub = lazy(() => import('./RecordsHub'));
const CourseOfferingCreate = lazy(() => import('./CourseOfferingCreate'));
const CourseOfferingsView = lazy(() => import('./CourseOfferingsView'));
const ScheduleTemplatesView = lazy(() => import('./ScheduleTemplatesView'));
const QualityPoliciesView = lazy(() => import('./QualityPoliciesView'));
const WeeklySchedule = lazy(() => import('./WeeklySchedule'));
const NormalStudentWorkspace = lazy(() => import('./NormalStudentWorkspace'));
const WalletView = lazy(() => import('./WalletView'));
const AdvisingStudentsView = lazy(() => import('./AdvisingStudentsView'));
const AcademicHistory = lazy(() => import('./AcademicHistory'));
const SchedulingPreferences = lazy(() => import('./SchedulingPreferences'));
const AcademicTermsView = lazy(() => import('./AcademicTermsView'));
const ExamPeriodsView = lazy(() => import('./ExamPeriodsView'));
const ExamPreparation = lazy(() => import('./ExamPreparation'));
const CourseCatalogueView = lazy(() => import('./CourseCatalogueView'));
const AdvisorsView = lazy(() => import('./AdvisorsView'));
const AdvisingDraftSchedule = lazy(() => import('./AdvisingDraftSchedule'));
const AdvisorAvailability = lazy(() => import('./AdvisorAvailability'));
const AdvisorAppointmentBooking = lazy(() => import('./AdvisorAppointmentBooking'));
const AdvisingChat = lazy(() => import('./AdvisingChat'));
const AdvisingAnnouncements = lazy(() => import('./AdvisingAnnouncements'));
const CommunicationOversight = lazy(() => import('./CommunicationOversight'));

const pageTitles = {
  qualityPolicies: 'Schedule quality policy',
  myExitExams: 'My exit-exam requests',
  myExaminations: 'My examinations',
  myGraduationPlan: 'My graduation plan',
  submittedGraduationPlans: 'Graduation plans',
  financialRecords: 'Records',
  scheduleActivity: 'Records',
  home: 'Home',
  profile: 'My profile', weeklySchedule: 'Weekly schedule', wallet: 'Finances',
  registeredCourses: 'Registered courses', swaps: 'Swaps',
  academicHistory: 'Academic History', schedulingPreferences: 'Scheduling preferences',
  advisingRequests: 'Requests', advisingStudents: 'Advising students', advisingDraft: 'Advising draft schedule',
  notifications: 'Notifications', academicTerms: 'Academic terms', examPeriods: 'Examination periods', examPreparation: 'Exam preparation', courses: 'Course catalogue',
  createOffering: 'Create course offering', offerings: 'Course offerings',
  standardSchedules: 'Standard schedules', advisors: 'Advisor management', students: 'Students',
  advisorAvailability: 'My availability', appointmentBooking: 'Advisor appointments',
  advisorAppointments: 'Advisor appointments',
  consultationHistory: 'Consultation history',
  consultationOverview: 'Consultation overview',
  messages: 'Messages', announcements: 'Targeted announcements', communicationOversight: 'Communication oversight'
};

const advisingStudentSectionTitles = {
  history: 'Academic history',
  graduationPlan: 'Create graduation plan',
  graduationDrafts: 'My graduation-plan drafts',
  exitExam: 'Request an exit exam',
};

const emptyStudentFilters = {
  search: '', studentType: '', assignedAdvisor: '', major: '', semester: '', standing: '', workflowStatus: '', blockingStep: '', accountStatus: ''
};

const quickStudentFilters = ['studentType', 'assignedAdvisor', 'standing'];

const displayStatus = value => ({
  'Not Started': 'Not started',
  Draft: 'Draft',
  ReadyForReview: 'Ready for student review',
  ChangeRequestPending: 'Change request pending',
  PendingApproval: 'Pending approval',
  AwaitingPaymentChoice: 'Awaiting payment choice',
  ReadyToProcess: 'Ready to process',
  Deferred: 'Deferred to next installment',
  Processed: 'Processed',
  Reopened: 'Reopened',
  ScheduleAssigned: 'Schedule assigned',
  SwapRequestOpen: 'Swap request open',
  SwapCompleted: 'Swap completed',
  SwapWithdrawn: 'Swap withdrawn',
  SwapExpired: 'Swap expired',
}[value] || value);

const statusBadgeClass = value => ({
  ScheduleAssigned: 'badge-status-assigned',
  SwapRequestOpen: 'badge-status-pending',
  SwapCompleted: 'badge-status-completed',
  SwapWithdrawn: 'badge-status-withdrawn',
  SwapExpired: 'badge-status-expired',
  'Not Started': 'badge-status-neutral',
  Draft: 'badge-status-draft',
  ReadyForReview: 'badge-status-review',
  ChangeRequestPending: 'badge-status-pending',
  PendingApproval: 'badge-status-approval',
  AwaitingPaymentChoice: 'badge-status-payment',
  Deferred: 'badge-status-deferred',
  ReadyToProcess: 'badge-status-ready',
  Processed: 'badge-status-completed',
  Reopened: 'badge-status-reopened',
}[value] || 'badge-status-neutral');

const standingBadgeClass = value => {
  const v = (value || '').toLowerCase();
  if (v.includes('good')) return 'badge-standing-good';
  if (v.includes('warning')) return 'badge-standing-warning';
  if (v.includes('probation')) return 'badge-standing-probation';
  return 'badge-standing-neutral';
};

function App() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() =>
    googleCalendarError(new URLSearchParams(window.location.search).get('google_calendar'))
  );

  const [notice, setNotice] = useState(() =>
    new URLSearchParams(window.location.search).get('google_calendar') === 'connected'
      ? 'Google Calendar connected successfully.'
      : ''
  );

  const [initialLocation] = useState(() => readWorkspaceLocation(window.location.search));
  const [selectedTab, setTab] = useState(initialLocation.page);
  const normalStudent = isNormalStudent(profile);
  const [scheduleStudentId, setScheduleStudentId] = useState(initialLocation.page === 'weeklySchedule' ? initialLocation.studentId : '');
  const requiresStudentProfile = profile?.role === 'Advisor' && !scheduleStudentId;
  const tab = (profile && !canAccessPage(profile, selectedTab)) || (selectedTab === 'weeklySchedule' && (normalStudent || requiresStudentProfile)) ? 'home' : selectedTab;
  const [courseEditorOpen, setCourseEditorOpen] = useState(false);
  const [termEditorOpen, setTermEditorOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const pageHeading = useRef(null);
  // REQ 159: request type to show when a chat record card opens the Requests page.
  const [requestFocus, setRequestFocus] = useState({ type: '', key: 0 });
  const [advisingDraftStudentId, setAdvisingDraftStudentId] = useState(initialLocation.page === 'advisingDraft' ? initialLocation.studentId : '');
  const [offeringsResetKey, setOfferingsResetKey] = useState(0);
  const [notificationFeed, setNotificationFeed] = useState(emptyNotificationFeed);
  const { notifications, nextCursor, unread, loaded: notificationsLoaded } = notificationFeed;
  const [notificationLoadFailed, setNotificationLoadFailed] = useState(false);
  const notificationGeneration = useRef(0);
  const clearNotifications = useCallback(() => {
    notificationGeneration.current++;
    setNotificationFeed(emptyNotificationFeed());
    setNotificationLoadFailed(false);
  }, []);

  // Academic Terms State (REQ 16, 17)
  const [academicTerms, setAcademicTerms] = useState([]);
  const [termListLoading, setTermListLoading] = useState(false);
  const [termSearch, setTermSearch] = useState('');

  const [selectedAcademicTerm, setSelectedAcademicTerm] = useState(null);
  const [academicTermForm, setAcademicTermForm] = useState({
    year: '',
    season: 'Winter',
    termCode: '',
    termStart: '',
    termEnd: '',
    teachingStart: '',
    teachingEnd: '',
    advisingDeadline: '',
    swapDeadline: ''
  });

  // Course Catalogue State (REQ 18, 19, 20, 21, 128)
  const [courses, setCourses] = useState([]);
  const [courseListLoading, setCourseListLoading] = useState(false);
  const [courseSearch, setCourseSearch] = useState('');
  const [courseTypeFilter, setCourseTypeFilter] = useState('');
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [csvFile, setCsvFile] = useState(null);
  const [csvValidation, setCsvValidation] = useState(null);
  const [courseForm, setCourseForm] = useState({
    courseCode: '',
    title: '',
    credits: '',
    courseType: 'Core',
    faculty: '',
    major: '',
    recommendedSemester: '',
    offeringSeason: 'Winter',
    restrictedWith: [], prerequisites: ''
  });

  const termDraft = useLocalDraft(`${profile?.id}:term:${selectedAcademicTerm?._id || 'new'}`);
  const courseDraft = useLocalDraft(`${profile?.id}:course:${selectedCourse?._id || 'new'}`);

  // Student Management State
  const [students, setStudents] = useState([]);
  const [studentCursor, setStudentCursor] = useState(null);
  const [studentsTerm, setStudentsTerm] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [advisingStudentView, setAdvisingStudentView] = useState(null);
  const [studentHistoryOpen, setStudentHistoryOpen] = useState(false);
  const activeStudent = tab === 'students' ? selectedStudent : null;
  const studentName = activeStudent?.user.fullName || 'Student profile';
  const coordinatorAdvisingStudent = profile?.role === 'Coordinator' && activeStudent?.student.studentType === 'Advising';
  const viewingStudentHistory = coordinatorAdvisingStudent && studentHistoryOpen;
  const activeAdvisingStudent = tab === 'advisingStudents' && profile?.role === 'Advisor' ? advisingStudentView : null;
  const advisingSectionTitle = advisingStudentSectionTitles[activeAdvisingStudent?.section];
  const studentPageTitle = activeStudent ? viewingStudentHistory ? 'Academic history' : studentName :
    advisingSectionTitle || activeAdvisingStudent?.student.fullName;
  const showProfileHeading = (activeStudent && !viewingStudentHistory) || (activeAdvisingStudent && !advisingSectionTitle);
  const [assignmentAdvisorId, setAssignmentAdvisorId] = useState('');
  const [filters, setFilters] = useState(emptyStudentFilters);
  const [studentSearchInput, setStudentSearchInput] = useState('');
  const [filterOptions, setFilterOptions] = useState({
    studentTypes: ['Normal', 'Advising'],
    advisors: [],
    majors: ['Computer Science', 'DMET'],
    semesters: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    standings: ['Good', 'Warning', 'Probation'],
    blockingSteps: [
      'Advisor draft schedule',
      'Student review',
      'Change request pending',
      'Pending approval',
      'Payment choice',
      'Ready to process'
    ],
    accountStatuses: ['Active', 'Inactive'],
    workflowStatuses: [
      {
        group: 'Normal Student Statuses',
        items: [
          { value: 'ScheduleAssigned', label: 'Schedule Assigned' },
          { value: 'SwapRequestOpen', label: 'Swap Request Open' },
          { value: 'SwapCompleted', label: 'Swap Completed' },
          { value: 'SwapWithdrawn', label: 'Swap Withdrawn' },
          { value: 'SwapExpired', label: 'Swap Expired' }
        ]
      },
      {
        group: 'Advising Student Statuses',
        items: [
          { value: 'Not Started', label: 'Not Started' },
          { value: 'Draft', label: 'Draft' },
          { value: 'ReadyForReview', label: 'Ready for Student Review' },
          { value: 'ChangeRequestPending', label: 'Change Request Pending' },
          { value: 'PendingApproval', label: 'Pending Approval' },
          { value: 'AwaitingPaymentChoice', label: 'Awaiting Payment Choice' },
          { value: 'Deferred', label: 'Deferred to Next Installment' },
          { value: 'ReadyToProcess', label: 'Ready to Process' },
          { value: 'Processed', label: 'Processed' },
          { value: 'Reopened', label: 'Reopened' }
        ]
      }
    ]
  });

  // Advisor Management State (Req 11, 12, 13)
  const [advisors, setAdvisors] = useState([]);
  const [advisorEmail, setAdvisorEmail] = useState('');
  const [lookupUser, setLookupUser] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState(null);

  useEffect(() => {
    let active = true;
    api('/me').then(data => {
      if (active) {
        setProfile(data.profile);
        if (data.profile?.role === 'Coordinator' || data.profile?.role === 'Administrator') {
          loadAdvisors();
          loadStudentFilterOptions();
          if (initialLocation.page === 'students') loadStudents();
        }
        if (data.profile?.role === 'Administrator') {
          if (initialLocation.page === 'courses') loadCourses();
          if (initialLocation.page === 'academicTerms') loadAcademicTerms();
        }
      }
    })
      .catch(err => { if (active && err.status !== 401) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const handleError = useCallback(err => {
    if (err.status === 401) {
      setProfile(null);
      setAdvisingStudentView(null);
      setScheduleStudentId('');
      clearNotifications();
      setMode('login');
      setPassword('');
      setShowPassword(false);
    }
    setError(err.message);
  }, [clearNotifications]);

  useEffect(() => {
    const url = new URL(window.location.href);

    if (url.searchParams.has('google_calendar')) {
      url.searchParams.delete('google_calendar');
      window.history.replaceState(
        {},
        '',
        `${url.pathname}${url.search}${url.hash}`
      );
    }
  }, []);

  const loadNotifications = useCallback(async (cursor, { background = false, isCurrent = () => true } = {}) => {
    const generation = notificationGeneration.current;
    const data = await api('/notifications' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
    if (generation !== notificationGeneration.current || !isCurrent()) return;
    if (!Array.isArray(data?.notifications) || !Number.isFinite(data.unreadCount)) {
      throw new Error('Notifications could not be loaded. Please try again.');
    }
    setNotificationFeed(current => mergeNotificationPage(current, data, cursor ? 'append' : background ? 'background' : 'replace'));
    setNotificationLoadFailed(false);
  }, []);

  const handleNotificationLoadError = useCallback(err => {
    if (err.status !== 401) setNotificationLoadFailed(true);
    handleError(err);
  }, [handleError]);

  const notificationAccountId = profile?.id || profile?._id;
  // REQ 156/157: one shared private-chat connection for Advisors and advising students (closed on logout).
  const chatOwner = profile && (profile.role === 'Advisor' || (profile.role === 'Student' && profile.student?.studentType === 'Advising'))
    ? notificationAccountId : null;
  const chatSocket = useChatSocket(chatOwner);
  const chatUnread = useChatUnread(chatSocket, Boolean(chatOwner));
  useEffect(() => {
    if (!notificationAccountId) return;
    return startNotificationPolling({
      refresh: isCurrent => loadNotifications(undefined, { background: true, isCurrent }),
      onError: handleNotificationLoadError
    });
  }, [notificationAccountId, loadNotifications, handleNotificationLoadError]);

  async function login(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      await api('/auth/login', { method: 'POST', body: { email, password }, notify: false });
      setPassword('');
      setShowPassword(false);
      const { profile: signedInProfile } = await api('/me');
      setTab(/^[a-f\d]{24}$/i.test(new URLSearchParams(window.location.search).get('payment_request') || '') ? 'advisingRequests' : 'home');
      setProfile(signedInProfile);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function requestCode(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/auth/password-reset/request', { method: 'POST', body: { email } });
      setNotice(data.message); setMode('reset'); setCode(''); setPassword(''); setConfirm('');
      setShowPassword(false);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function resetPassword(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (password !== confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      const data = await api('/auth/password-reset/confirm', { method: 'POST', body: { email, code, password } });
      setMode('login'); setNotice(data.message); setPassword(''); setConfirm(''); setCode('');
      setShowPassword(false);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/auth/logout', { method: 'POST', notify: false });
      setProfile(null); setAdvisingStudentView(null); setScheduleStudentId(''); clearNotifications(); setPassword('');
      setMode('login');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function refreshNotifications(cursor) {
    setBusy(true); setError('');
    try { await loadNotifications(cursor); } catch (err) { handleNotificationLoadError(err); } finally { setBusy(false); }
  }

  async function markRead(id) {
    setBusy(true); setError('');
    try {
      const data = await api('/notifications/' + id + '/read', { method: 'PATCH', notify: false });
      setNotificationFeed(current => markNotificationRead(current, data.notification));
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  const loadAcademicTerms = async () => {
    setTermListLoading(true);
    try {
      const data = await api('/academic-terms');
      setAcademicTerms(data.terms || []);
    } catch (error) {
      handleError(error);
    } finally {
      setTermListLoading(false);
    }
  };

  async function loadCourses() {
    setCourseListLoading(true);
    try {
      const data = await api('/courses');
      setCourses(data.courses || []);
    } catch (err) {
      handleError(err);
    } finally {
      setCourseListLoading(false);
    }
  }

  async function createCourse(event) {
    event.preventDefault();

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const prerequisiteCodes = courseForm.prerequisites
        .split(',')
        .map(code => code.trim().toUpperCase())
        .filter(Boolean);

      const missingPrerequisites = prerequisiteCodes.filter(
        code =>
          !courses.some(
            course => course.courseCode.toUpperCase() === code
          )
      );

      if (missingPrerequisites.length > 0) {
        setError(
          `Prerequisite course(s) not found: ${missingPrerequisites.join(', ')}.`
        );
        setBusy(false);
        return;
      }

      const prerequisites = prerequisiteCodes.map(
        code =>
          courses.find(
            course => course.courseCode.toUpperCase() === code
          )._id
      );

      const data = await api('/courses', {
        method: 'POST',
        body: {
          ...courseForm,
          credits: Number(courseForm.credits),
          recommendedSemester: Number(courseForm.recommendedSemester),
          prerequisites
        }
      });

      courseDraft.clear(); setCourseEditorOpen(false);
      setNotice(data.message || 'Course created successfully.');

      setCourseForm({
        courseCode: '',
        title: '',
        credits: '',
        courseType: 'Core',
        faculty: '',
        major: '',
        recommendedSemester: '',
        offeringSeason: 'Winter',
        restrictedWith: [], prerequisites: ''
      });

      await loadCourses();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function updateCourse(event) {
    event.preventDefault();

    if (!selectedCourse) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const prerequisiteCodes = courseForm.prerequisites
        .split(',')
        .map(code => code.trim().toUpperCase())
        .filter(Boolean);

      const missingPrerequisites = prerequisiteCodes.filter(
        code =>
          !courses.some(
            course => course.courseCode.toUpperCase() === code
          )
      );

      if (missingPrerequisites.length > 0) {
        setError(
          `Prerequisite course(s) not found: ${missingPrerequisites.join(', ')}.`
        );
        setBusy(false);
        return;
      }

      const prerequisites = prerequisiteCodes.map(
        code =>
          courses.find(
            course => course.courseCode.toUpperCase() === code
          )._id
      );

      const data = await api(
        '/courses/' + selectedCourse._id,
        {
          method: 'PATCH',
          body: {
            ...courseForm,
            credits: Number(courseForm.credits),
            recommendedSemester: Number(courseForm.recommendedSemester),
            prerequisites
          }
        }
      );

      courseDraft.clear(); setCourseEditorOpen(false);
      setNotice(data.message || 'Course updated successfully.');
      setCourseEditorOpen(false); setSelectedCourse(null);

      setCourseForm({
        courseCode: '',
        title: '',
        credits: '',
        courseType: 'Core',
        faculty: '',
        major: '',
        recommendedSemester: '',
        offeringSeason: 'Winter',
        restrictedWith: [], prerequisites: ''
      });

      await loadCourses();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function deleteCourse(course) {
    const confirmed = await askToConfirm(`Delete ${course.courseCode} from the catalogue? This cannot be undone.`, { title: 'Delete course', destructive: true });

    if (!confirmed) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const data = await api('/courses/' + course._id, {
        method: 'DELETE'
      });

      setNotice(data.message || 'Course deleted successfully.');

      if (selectedCourse?._id === course._id) {
        setSelectedCourse(null);
      }

      setCourseForm({
        courseCode: '',
        title: '',
        credits: '',
        courseType: 'Core',
        faculty: '',
        major: '',
        recommendedSemester: '',
        offeringSeason: 'Winter',
        restrictedWith: [], prerequisites: ''
      });

      await loadCourses();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function validateCourseCsv() {
    if (!csvFile) {
      setError('Please select a CSV file first.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    setCsvValidation(null);

    try {
      const csvText = await csvFile.text();

      const data = await api('/courses/import/validate', {
        method: 'POST',
        body: {
          csv: csvText
        }
      });

      const validationResult = {
        ...data,
        valid: true
      };

      setCsvValidation(validationResult);
      setNotice('CSV is valid and ready to import.');
    } catch (err) {
      if (err.errors?.length) {
        setCsvValidation({
          valid: false,
          errors: err.errors
        });
        setError('CSV validation failed. Please fix the errors and validate again.');
      } else {
        handleError(err);
      }
    } finally {
      setBusy(false);
    }
  }

  async function importCoursesCsv() {
    if (!csvFile) {
      setError('Please select a CSV file first.');
      return;
    }

    if (!csvValidation?.valid) {
      setError('Please validate a valid CSV before importing.');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const csvText = await csvFile.text();

      const data = await api('/courses/import', {
        method: 'POST',
        body: {
          csv: csvText
        }
      });

      setNotice(
        data.message ||
        `Import complete. Created: ${data.summary?.created || 0}, Updated: ${data.summary?.updated || 0}.`
      );

      setCsvFile(null);
      setCsvValidation(null);

      await loadCourses();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function createAcademicTerm(event) {
    event.preventDefault();

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const data = await api('/academic-terms', {
        method: 'POST',
        body: academicTermForm
      });

      termDraft.clear(); setTermEditorOpen(false);
      setNotice(data.message || 'Academic term created successfully.');
      setAcademicTermForm({
        year: '',
        season: 'Winter',
        termCode: '',
        termStart: '',
        termEnd: '',
        teachingStart: '',
        teachingEnd: '',
        advisingDeadline: '',
        swapDeadline: ''
      });

      await loadAcademicTerms();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function updateAcademicTerm(event) {
    event.preventDefault();

    if (!selectedAcademicTerm) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const data = await api(
        '/academic-terms/' + selectedAcademicTerm._id,
        {
          method: 'PATCH',
          body: academicTermForm
        }
      );

      termDraft.clear(); setTermEditorOpen(false);
      setNotice(data.message || 'Academic term updated successfully.');
      setTermEditorOpen(false); setSelectedAcademicTerm(null);

      setAcademicTermForm({
        year: '',
        season: 'Winter',
        termCode: '',
        termStart: '',
        termEnd: '',
        teachingStart: '',
        teachingEnd: '',
        advisingDeadline: '',
        swapDeadline: ''
      });

      await loadAcademicTerms();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function loadStudentFilterOptions() {
    try {
      const data = await api('/students/filter-options');
      if (data) {
        setFilterOptions(prev => ({
          ...prev,
          studentTypes: data.studentTypes || prev.studentTypes,
          advisors: data.advisors || prev.advisors,
          majors: Array.from(new Set([...prev.majors, ...(data.majors || [])])),
          semesters: data.semesters || prev.semesters,
          standings: Array.from(new Set([...prev.standings, ...(data.standings || [])])),
          blockingSteps: Array.from(new Set([...prev.blockingSteps, ...(data.blockingSteps || [])])),
          accountStatuses: data.accountStatuses || prev.accountStatuses,
          workflowStatuses: data.workflowStatuses || prev.workflowStatuses
        }));
      }
    } catch {
      // Keep static defaults on failure
    }
  }

  async function loadStudents(cursor = null, customFilters = null) {
    setBusy(true); setError('');
    try {
      const activeFilters = customFilters || filters;
      const query = new URLSearchParams();
      Object.entries(activeFilters).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          query.append(key, val);
        }
      });
      if (cursor) query.append('cursor', cursor);

      const data = await api('/students?' + query.toString());
      setStudents(current => cursor ? [...current, ...data.students] : data.students);
      setStudentCursor(data.nextCursor);
      setStudentsTerm(data.term);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  function applyStudentFilters(updated) {
    setFilters(updated);
    setStudents([]);
    setStudentCursor(null);
    loadStudents(null, updated);
  }

  function handleClearFilters() {
    setStudentSearchInput('');
    applyStudentFilters(emptyStudentFilters);
  }

  const studentFilterGroups = [
    {
      title: 'Student details', fields: [
        {
          name: 'studentType', label: 'Student Type', placeholder: 'All student types',
          options: filterOptions.studentTypes.map(value => ({ value, label: `${value} Student` }))
        },
        {
          name: 'assignedAdvisor', label: 'Assigned Advisor', placeholder: 'All advisors',
          options: [{ value: 'unassigned', label: 'Unassigned / None' },
          ...(filterOptions.advisors.length ? filterOptions.advisors : advisors).map(advisor => ({ value: advisor.id, label: advisor.fullName }))]
        },
        { name: 'major', label: 'Major', placeholder: 'All majors', options: filterOptions.majors },
        {
          name: 'semester', label: 'Current Semester', placeholder: 'All semesters',
          options: filterOptions.semesters.map(semester => ({ value: String(semester), label: `Semester ${semester}` }))
        },
      ]
    },
    {
      title: 'Academic and account status', fields: [
        { name: 'standing', label: 'Academic Standing', placeholder: 'All standings', options: filterOptions.standings },
        { name: 'workflowStatus', label: 'Workflow Status', placeholder: 'All workflow statuses', optionGroups: filterOptions.workflowStatuses },
        {
          name: 'blockingStep', label: 'Blocking Step', placeholder: 'All blocking steps',
          options: [{ value: 'none', label: 'None (No blocking step)' }, ...filterOptions.blockingSteps.filter(step => step && step.toLowerCase() !== 'none')]
        },
        { name: 'accountStatus', label: 'Account Status', placeholder: 'All account statuses', options: filterOptions.accountStatuses },
      ]
    },
  ];


  async function selectStudent(id) {
    setBusy(true); setError(''); setStudentHistoryOpen(false);
    try {
      const data = await api('/students/' + id);
      setSelectedStudent(data);
      setAssignmentAdvisorId(data.student.assignedAdvisor?._id || '');
      const available = await api('/advisors');
      setAdvisors(available.advisors || []);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  function closeStudentProfile() {
    setSelectedStudent(null);
    setStudentHistoryOpen(false);
    setNotice('');
    setError('');
  }

  async function assignAdvisor(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/students/' + selectedStudent.student._id + '/advisor', {
        method: 'PATCH', body: { advisorId: assignmentAdvisorId },
      });
      setSelectedStudent(current => ({ ...current, student: { ...current.student, assignedAdvisor: data.assignedAdvisor } }));
      setStudents(current => current.map(student => student._id === selectedStudent.student._id
        ? { ...student, assignedAdvisor: { id: String(data.assignedAdvisor._id), fullName: data.assignedAdvisor.fullName, email: data.assignedAdvisor.email } } : student));
      setNotice(data.message);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function toggleAccountStatus(userId, currentStatus) {
    const next = currentStatus === 'Active' ? 'Inactive' : 'Active';
    if (!await askToConfirm(`${next === 'Inactive' ? 'Deactivate' : 'Activate'} this account?`, { title: `${next === 'Inactive' ? 'Deactivate' : 'Activate'} account`, destructive: next === 'Inactive' })) return;
    setBusy(true); setError('');
    try {
      const data = await api('/users/' + userId + '/status', { method: 'PATCH', body: { accountStatus: next } });
      // Update the detail view with the new status
      setSelectedStudent(prev => prev ? { ...prev, user: { ...prev.user, accountStatus: data.user.accountStatus } } : prev);
      // Also update the student in the list so the table stays in sync
      setStudents(prev => prev.map(s => s.user.id === userId ? { ...s, user: { ...s.user, accountStatus: data.user.accountStatus } } : s));
      setNotice(data.message);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function loadAdvisors() {
    try {
      const data = await api('/advisors');
      setAdvisors(data.advisors || []);
    } catch (err) {
      console.error('Failed to load advisors:', err);
    }
  }

  async function handleAdvisorEmailChange(val) {
    const emailVal = val.trim().toLowerCase();
    setAdvisorEmail(emailVal);
    setLookupError('');
    setLookupUser(null);
    if (!emailVal || !emailVal.endsWith('@guc.edu.eg')) {
      return;
    }
    setLookupBusy(true);
    try {
      const res = await api('/advisors/lookup?email=' + encodeURIComponent(emailVal));
      setLookupUser(res.user);
    } catch (err) {
      setLookupError(err.message || 'Staff member not found.');
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleAddAdvisor(e) {
    if (e) e.preventDefault();
    if (!advisorEmail) return;
    setBusy(true);
    setError('');
    setNotice('');
    setCreatedCredentials(null);
    try {
      const res = await api('/advisors', {
        method: 'POST',
        body: { email: advisorEmail, fullName: lookupUser?.fullName }
      });
      setNotice(res.message);
      if (res.generatedPassword) {
        setCreatedCredentials({
          fullName: res.advisor.fullName,
          email: res.advisor.email,
          password: res.generatedPassword
        });
      }
      setAdvisorEmail('');
      setLookupUser(null);
      await loadAdvisors();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveAdvisor(targetEmail, targetName) {
    const emailToRemove = targetEmail || advisorEmail;
    const nameToRemove = targetName || lookupUser?.fullName || emailToRemove;
    if (!await askToConfirm(`Remove ${nameToRemove} from the advising system? Their access will be revoked. Past schedule activity remains available.`, { title: 'Remove advisor', destructive: true })) {
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api('/advisors', {
        method: 'DELETE',
        body: { email: emailToRemove }
      });
      setNotice(res.message);
      setCreatedCredentials(null);
      if (advisorEmail === emailToRemove) {
        setAdvisorEmail('');
        setLookupUser(null);
      }
      await loadAdvisors();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  function switchMode(value) {
    setShowPassword(false);
    setMode(value); setError(''); setNotice(''); setPassword(''); setConfirm(''); setCode('');
  }

  useEffect(() => {
    document.title = `${profile ? studentPageTitle || pageTitles[tab] || 'Academic workspace' : 'Sign in'} · GUC`;
    if (!profile) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    pageHeading.current?.focus({ preventScroll: true });
  }, [tab, profile, studentPageTitle]);

  useEffect(() => {
    if (!profile) return;
    const studentId = tab === 'weeklySchedule' ? scheduleStudentId : tab === 'advisingDraft' ? advisingDraftStudentId : '';
    const nextUrl = workspaceUrl(window.location.href, tab, studentId);
    if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, [tab, profile, scheduleStudentId, advisingDraftStudentId]);

  useEffect(() => {
    const id = tab === 'courses' && courseEditorOpen ? 'course-editor' : tab === 'academicTerms' && termEditorOpen ? 'term-editor' : null;
    if (id) {
      const form = document.getElementById(id);
      form?.scrollIntoView({ block: 'start', behavior: 'instant' });
      form?.querySelector('input:not([disabled])')?.focus({ preventScroll: true });
    }
  }, [tab, courseEditorOpen, termEditorOpen, selectedCourse, selectedAcademicTerm]);

  const visibleAcademicTerms = academicTerms.filter(term =>
    `${term.termCode} ${term.year} ${term.season}`.toLowerCase().includes(termSearch.trim().toLowerCase())
  );
  const visibleCourses = courses.filter(course => {
    const query = courseSearch.trim().toLowerCase();
    return (!query || [course.courseCode, course.title, course.faculty, course.major].some(value => String(value || '').toLowerCase().includes(query)))
      && (!courseTypeFilter || course.courseType === courseTypeFilter);
  });

  const termInvalidReason = Object.entries(academicTermForm).some(([, value]) => !value) ? 'Complete all term details and required dates.' : academicTermForm.termStart >= academicTermForm.termEnd ? 'The term end must follow the term start.' : academicTermForm.teachingStart > academicTermForm.teachingEnd || academicTermForm.teachingStart < academicTermForm.termStart || academicTermForm.teachingEnd > academicTermForm.termEnd ? 'Teaching dates must be ordered and fall within the term.' : '';
  const courseInvalidReason = !courseForm.courseCode.trim() || !courseForm.title.trim() || !Number.isInteger(Number(courseForm.credits)) || Number(courseForm.credits) < 1 || !Number.isInteger(Number(courseForm.recommendedSemester)) || Number(courseForm.recommendedSemester) < 1 ? 'Enter a course code, title, positive credit hours and a recommended semester.' : '';

  function selectAdvisingStudent(student) {
    setAdvisingStudentView(student ? { student, section: '' } : null);
  }

  function selectAdvisingStudentSection(section) {
    setAdvisingStudentView(current => current ? { ...current, section } : null);
  }

  // REQ 159/160: "Open record" from a chat card. The destination page re-checks access itself.
  function openChatRecord(target) {
    if (!target?.page) return;
    if (target.page === 'advisingDraft') {
      if (!canAccessPage(profile, 'advisingDraft') || !target.student) return;
      setAdvisingDraftStudentId(target.student);
      setTab('advisingDraft'); setError(''); setNotice('');
      return;
    }
    navigateWorkspace(target.page);
    // Applied after navigateWorkspace's reset so the card's request type wins.
    if (target.page === 'advisingRequests') setRequestFocus(current => ({ type: target.requestType || '', key: current.key + 1 }));
  }

  function navigateWorkspace(page) {
    if (!canAccessPage(profile, page)) return;
    setTab(page); setError(''); setNotice('');
    if (page === 'weeklySchedule') setScheduleStudentId('');
    if (page === 'advisingRequests') setRequestFocus(current => ({ type: '', key: current.key + 1 }));
    if (page === 'students') { setSelectedStudent(null); setStudentHistoryOpen(false); loadStudents(); loadStudentFilterOptions(); }
    if (page === 'advisingStudents') selectAdvisingStudent(null);
    if (page === 'offerings') setOfferingsResetKey(n => n + 1);
    if (page === 'courses') loadCourses();
    if (page === 'academicTerms') loadAcademicTerms();
    if (page === 'advisors') loadAdvisors();
    if (page === 'notifications') refreshNotifications();
  }

  // Surface every page-level error and success message as a toast instead of an inline banner.
  useEffect(() => { if (!loading && error) showToast(error, 'error'); }, [error, loading]);
  useEffect(() => { if (!loading && notice) showToast(notice, 'success'); }, [notice, loading]);

  if (loading) return <main className="portal-loading-screen"><LoadingIndicator label="Opening your account" variant="page" /></main>;

  return <div className={profile ? 'portal has-workspace' : 'portal auth-portal'}>
    <FeedbackLayer />
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <ActionButton type="button" className="brand" onClick={() => { if (profile) navigateWorkspace('home'); else switchMode('login'); }}><span className="brand-mark">GUC</span><span className="brand-words"><strong>University Schedule</strong><small>German University in Cairo</small></span></ActionButton>
      {profile && <div className="topbar-account">
        <NotificationDropdown key={notificationAccountId} notifications={notifications} unread={unread} busy={busy} onMarkRead={markRead}
          loaded={notificationsLoaded} loadFailed={notificationLoadFailed} active={tab === 'notifications'}
          onViewAll={() => {
            navigateWorkspace('notifications');
            if (tab === 'notifications') pageHeading.current?.focus({ preventScroll: true });
          }} />
        <ActionButton type="button" className={tab === 'profile' ? 'account-profile active' : 'account-profile'} aria-label={`Open profile for ${profile.fullName}`} aria-current={tab === 'profile' ? 'page' : undefined} title="My profile" onClick={() => navigateWorkspace('profile')}><span className="account-user-icon"><Icon name="user" size={20} /></span><span className="topbar-user"><strong>{profile.fullName}</strong><small>{profile.role}</small></span><Icon name="chevron" size={12} /></ActionButton>
        <ActionButton className="secondary" disabled={busy} onClick={logout}><Icon name="logout" size={16} />Log out</ActionButton>
      </div>}
    </header>
    {!profile ? <main className="auth-layout" data-mode={mode} id="main-content" tabIndex={-1}>
      <section className="welcome sign-in-cover"><div className="sign-in-cover-copy"><div className="flag-stripe" aria-hidden="true"><i /><i /><i /></div><p>German University in Cairo</p><p className="sign-in-cover-title">Your academic workspace</p>
        <p>Schedules, advising, and academic records in one place.</p></div>
      </section>
      <section className="auth-card" aria-labelledby="auth-title">
        <span className="sign-in-icon"><Icon name="shield" size={22} /></span>
        <h1 id="auth-title">{mode === 'login' ? 'Log in to your account' : mode === 'forgot' ? 'Reset your password' : 'Enter your reset code'}</h1>
        <p className="muted">{mode === 'login' ? 'Use the GUC credentials provided by your university.' : mode === 'forgot' ? 'We will send a one-time code to your GUC email.' : 'The code expires after 10 minutes. Choose a new password below.'}</p>
        <form onSubmit={mode === 'login' ? login : mode === 'forgot' ? requestCode : resetPassword}>
          <div className="auth-email-field">
            <label htmlFor="email">GUC email</label>
            <input id="email" name="email" type="email" autoComplete="username" maxLength={254} required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} placeholder="name@student.guc.edu.eg" />
          </div>
          {mode === 'reset' && <><label htmlFor="code">One-time code</label><input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={e => setCode(e.target.value)} placeholder="6-digit code" /></>}
          {mode !== 'forgot' && <div className="auth-password-field">
            <label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</label>
            <div className="password-control">
              <input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} minLength={mode === 'reset' ? 12 : 1} maxLength={128} required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" />
              <button type="button" className="password-visibility" aria-controls="password" aria-label={showPassword ? 'Hide password' : 'Show password'} disabled={busy} onClick={() => setShowPassword(value => !value)}>
                <Icon name={showPassword ? 'eye' : 'eye-off'} size={19} />
              </button>
            </div>
          </div>}
          {mode === 'reset' && <><p className="field-hint">Use 12–128 characters.</p><label htmlFor="confirm">Confirm new password</label><input id="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={busy} value={confirm} onChange={e => setConfirm(e.target.value)} /></>}
          {mode === 'login' && <ActionButton type="button" className="text-button auth-forgot-link" disabled={busy} onClick={() => switchMode('forgot')}>
            Forgot your password?
          </ActionButton>}
          <ActionButton className="primary" disabled={busy} loading={busy}>{mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset code' : 'Save new password'}</ActionButton>
        </form>
        {mode !== 'login' && <ActionButton className="text-button" disabled={busy} onClick={() => switchMode('login')}>Back to login</ActionButton>}
        {mode === 'reset' && <ActionButton className="text-button" disabled={busy} onClick={requestCode}>Resend code</ActionButton>}
        <p className="account-note">Accounts are provided by the university. Only active accounts can log in.</p>
      </section>
    </main> : <main className="account-layout">
      <aside id="workspace-navigation" aria-label="Main navigation">
        <nav className="workspace-nav" aria-label="Workspace pages">
          {navigationGroupsFor(profile).map(group => <div className="workspace-nav-group" role="group" aria-label={group.label} key={group.label}><p>{group.label}</p>{group.pages.map(item => <ActionButton type="button" key={item.tab}
            className={(tab === item.tab || (item.tab === 'courses' && ['createOffering', 'offerings'].includes(tab))) ? 'nav active' : 'nav'}
            aria-label={item.tab === 'messages' && chatUnread ? `${item.label}, ${chatUnread} unread` : item.label} title={item.label} onClick={() => navigateWorkspace(item.tab)}>
            <Icon name={item.icon} /><span className="nav-label">{item.label}</span>
            {item.tab === 'messages' && chatUnread > 0 && <span className="nav-badge" aria-hidden="true">{chatUnread > 99 ? '99+' : chatUnread}</span>}
          </ActionButton>)}</div>)}
        </nav>
        <div className="sidebar-bottom"><span className="sidebar-tricolor" aria-hidden="true" /><span>German University in Cairo</span></div>
      </aside>
      <section className="account-content" id="main-content" tabIndex={-1} ref={!showProfileHeading ? pageHeading : undefined}>
        {tab !== 'home' && <div className="workspace-page-heading"><Breadcrumbs items={[
          { label: 'Home', onClick: () => { setTab('home'); setError(''); setNotice(''); } },
          ...(['createOffering', 'offerings'].includes(tab) ? [{ label: 'Course catalogue', onClick: () => { setTab('courses'); loadCourses(); } }] : []),
          ...(tab === 'advisingDraft' ? [{ label: 'Students', onClick: () => setTab(profile.role === 'Advisor' ? 'advisingStudents' : 'students') }] : []),
          ...(tab === 'courses' && courseEditorOpen ? [{ label: 'Course catalogue', onClick: () => setCourseEditorOpen(false) }] : []),
          ...(tab === 'academicTerms' && termEditorOpen ? [{ label: 'Academic terms', onClick: () => setTermEditorOpen(false) }] : []),
          ...(activeStudent ? [
            { label: 'Students', onClick: closeStudentProfile },
            { label: studentName, onClick: () => setStudentHistoryOpen(false) },
            ...(viewingStudentHistory ? [{ label: 'Academic history' }] : [])
          ] : activeAdvisingStudent ? [
            { label: 'Advising students', onClick: () => selectAdvisingStudent(null) },
            { label: activeAdvisingStudent.student.fullName || 'Student profile', onClick: () => selectAdvisingStudentSection('') },
            ...(advisingSectionTitle ? [{ label: advisingSectionTitle }] : [])
          ] : [{ label: tab === 'courses' && courseEditorOpen ? selectedCourse ? 'Edit course' : 'Create course' : tab === 'academicTerms' && termEditorOpen ? selectedAcademicTerm ? 'Edit academic term' : 'Create academic term' : pageTitles[tab] }])
        ]} /></div>}

        <Suspense fallback={<LoadingIndicator label="Loading this page" variant="page" />}>
          {(normalStudent && ['home', 'registeredCourses', 'swaps'].includes(tab)) || (profile.role === 'Student' && ['home', 'registeredCourses'].includes(tab)) ? <NormalStudentWorkspace key={profile.id} page={tab}
            profile={profile} onNavigate={navigateWorkspace} onError={handleError} formatScheduleStatus={displayStatus} /> :
            tab === 'myExaminations' && canAccessPage(profile, tab) ? <StudentExaminations key={profile.id} profile={profile} onError={handleError} /> :
            tab === 'messages' && canAccessPage(profile, tab) ? <AdvisingChat key={profile.id} profile={profile} socket={chatSocket} onOpenRecord={openChatRecord} /> :
            tab === 'announcements' && canAccessPage(profile, tab) ? <AdvisingAnnouncements key={profile.id} socket={chatSocket} /> :
            tab === 'communicationOversight' && canAccessPage(profile, tab) ? <CommunicationOversight key={profile.id} /> :
            tab === 'myExitExams' && canAccessPage(profile, tab) ? <StudentExitExamRequests key={profile.id} onError={handleError} onBack={() => setTab('home')} /> :
              tab === 'qualityPolicies' && canAccessPage(profile, tab) ? <QualityPoliciesView key={profile.id} onError={handleError} /> :
              tab === 'myGraduationPlan' && canAccessPage(profile, tab) ? <MyGraduationPlan key={profile.id} onError={handleError} onBack={() => setTab('home')} /> :
                tab === 'submittedGraduationPlans' && canAccessPage(profile, tab) ? <SubmittedGraduationPlans key={profile.id} role={profile.role} onError={handleError} /> :
                  tab === 'financialRecords' && canAccessPage(profile, tab) ? (['Coordinator', 'Administrator'].includes(profile.role)
                    ? <RecordsHub key={`${profile.id}-records`} role={profile.role} initialSection="activity" onBack={() => setTab('home')} />
                    : <FinancialRecords role={profile.role} onBack={() => setTab('home')} />) : tab === 'advisingRequests' ? <AdvisingRequests key={`requests-${requestFocus.key}`} initialRequestType={requestFocus.type} role={profile.role} draftOwner={profile.id} onError={handleError} onBack={() => setTab('home')} /> : tab === 'wallet' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <WalletView key={profile.id} onError={handleError} /> : tab === 'academicHistory' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <AcademicHistory key={profile.id} path="/academic-history/me" onError={handleError} /> : tab === 'schedulingPreferences' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <SchedulingPreferences draftOwner={profile.id} key={profile.id} onError={handleError} /> : tab === 'advisingStudents' && profile.role === 'Advisor' ? <AdvisingStudentsView
                      key={profile.id}
                      advisorId={profile.id}
                      studentView={activeAdvisingStudent}
                      onSelectStudent={selectAdvisingStudent}
                      onSelectSection={selectAdvisingStudentSection}
                      headingRef={pageHeading}
                      scheduleStatusClass={statusBadgeClass}
                      academicStandingClass={standingBadgeClass}
                      onError={handleError}
                      onViewSchedule={studentId => {
                        setScheduleStudentId(studentId);
                        setTab('weeklySchedule');
                        setError('');
                        setNotice('');
                      }}
                      onViewDraft={studentId => {
                        setAdvisingDraftStudentId(studentId);
                        setTab('advisingDraft');
                        setError('');
                        setNotice('');
                      }}
                    /> : tab === 'advisingDraft' && ['Advisor', 'Coordinator'].includes(profile.role) ? (<AdvisingDraftSchedule role={profile.role} draftOwner={profile.id} key={`${profile.id}-${advisingDraftStudentId}`} studentId={advisingDraftStudentId} onError={handleError} onBack={() => { setTab(profile.role === 'Advisor' ? 'advisingStudents' : 'students'); setError(''); setNotice(''); }} />

                    ) : tab === 'scheduleActivity' && canAccessPage(profile, tab) ? <RecordsHub key={`${profile.id}-activity`} role={profile.role} initialSection="activity" onBack={() => setTab('home')} />
                    : tab === 'advisorAvailability' && profile.role === 'Advisor' ? <AdvisorAvailability key={profile.id} /> : tab === 'appointmentBooking' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <AdvisorAppointmentBooking key={profile.id} /> :

                    tab === 'consultationOverview' && canAccessPage(profile, tab) ? <ConsultationOverview key={profile.id} /> :
                    tab === 'consultationHistory' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <StudentConsultationHistory key={profile.id} onNavigate={navigateWorkspace} /> :

                    tab === 'advisorAppointments' && profile.role === 'Advisor' ? <AdvisorConsultations key={profile.id} /> :

                    tab === 'weeklySchedule' ? <WeeklySchedule key={`${profile.id}-${scheduleStudentId}`}


                        role={profile.role} studentId={scheduleStudentId} onError={handleError} /> : tab === 'createOffering' ? <CourseOfferingCreate draftOwner={profile.id} onError={handleError} onCancel={() => { setTab('courses'); loadCourses(); }} /> : tab === 'offerings' ? <CourseOfferingsView key={offeringsResetKey} draftOwner={profile.id} onError={handleError} /> : tab === 'standardSchedules' ? <ScheduleTemplatesView draftOwner={profile.id} onError={handleError} /> : tab === 'home' ? <WorkspaceOverview
                          profile={profile} onNavigate={navigateWorkspace} unread={unread} scheduleStatus={displayStatus(profile.student?.scheduleStatus)}>
                          {profile.role === 'Coordinator' && <Suspense fallback={<LoadingIndicator label="Loading pending work" variant="page" />}>
                            <PendingWorkDashboard onNavigate={navigateWorkspace} />
                          </Suspense>}
                          {profile.role === 'Administrator' && <Suspense fallback={<LoadingIndicator label="Loading overview" variant="page" />}>
                            <AdminHomeDashboard onNavigate={navigateWorkspace} onError={handleError} />
                          </Suspense>}
                          {profile.role === 'Advisor' && <Suspense fallback={<LoadingIndicator label="Loading overview" variant="page" />}>
                            <AdvisorHomeDashboard advisorId={profile.id} onNavigate={navigateWorkspace} onError={handleError} />
                          </Suspense>}
                        </WorkspaceOverview> : tab === 'profile' ? <MyProfileView profile={profile}
                          scheduleStatus={displayStatus(profile.student?.scheduleStatus)} scheduleClass={statusBadgeClass(profile.student?.scheduleStatus)}
                          standingClass={standingBadgeClass(profile.student?.academicStanding)} /> :
                          tab === 'notifications' ? <NotificationCenter key={profile.id} notifications={notifications} unread={unread} busy={busy}
                            loaded={notificationsLoaded} loadFailed={notificationLoadFailed} nextCursor={nextCursor} onRefresh={refreshNotifications} onMarkRead={markRead} /> :
                            tab === 'advisors' ? (
                              <AdvisorsView
                                advisors={advisors}
                                advisorEmail={advisorEmail}
                                lookupUser={lookupUser}
                                lookupError={lookupError}
                                lookupBusy={lookupBusy}
                                createdCredentials={createdCredentials}
                                setCreatedCredentials={setCreatedCredentials}
                                busy={busy}
                                onEmailChange={handleAdvisorEmailChange}
                                onAddAdvisor={handleAddAdvisor}
                                onRemoveAdvisor={handleRemoveAdvisor}
                                onRefresh={loadAdvisors}
                              />
                            ) :
                              tab === 'examPreparation' ? <ExamPreparation onError={handleError} /> : tab === 'examPeriods' ? <ExamPeriodsView onError={handleError} /> : tab === 'academicTerms' ? (
                                <AcademicTermsView
                                  academicTerms={academicTerms}
                                  visibleAcademicTerms={visibleAcademicTerms}
                                  termSearch={termSearch}
                                  setTermSearch={setTermSearch}
                                  termListLoading={termListLoading}
                                  busy={busy}
                                  termEditorOpen={termEditorOpen}
                                  setTermEditorOpen={setTermEditorOpen}
                                  selectedAcademicTerm={selectedAcademicTerm}
                                  setSelectedAcademicTerm={setSelectedAcademicTerm}
                                  academicTermForm={academicTermForm}
                                  setAcademicTermForm={setAcademicTermForm}
                                  termDraft={termDraft}
                                  termInvalidReason={termInvalidReason}
                                  onCreateTerm={createAcademicTerm}
                                  onUpdateTerm={updateAcademicTerm}
                                  onRefresh={loadAcademicTerms}
                                  onClearFeedback={() => { setError(''); setNotice(''); }}
                                />
                              ) :

                                tab === 'courses' ? (
                                  <CourseCatalogueView
                                    role={profile.role}
                                    courses={courses}
                                    visibleCourses={visibleCourses}
                                    courseListLoading={courseListLoading}
                                    busy={busy}
                                    courseSearch={courseSearch}
                                    setCourseSearch={setCourseSearch}
                                    courseTypeFilter={courseTypeFilter}
                                    setCourseTypeFilter={setCourseTypeFilter}
                                    courseEditorOpen={courseEditorOpen}
                                    setCourseEditorOpen={setCourseEditorOpen}
                                    selectedCourse={selectedCourse}
                                    setSelectedCourse={setSelectedCourse}
                                    courseForm={courseForm}
                                    setCourseForm={setCourseForm}
                                    courseInvalidReason={courseInvalidReason}
                                    onCreateCourse={createCourse}
                                    onUpdateCourse={updateCourse}
                                    onDeleteCourse={deleteCourse}
                                    csvImportOpen={csvImportOpen}
                                    setCsvImportOpen={setCsvImportOpen}
                                    csvFile={csvFile}
                                    setCsvFile={setCsvFile}
                                    csvValidation={csvValidation}
                                    setCsvValidation={setCsvValidation}
                                    onValidateCsv={validateCourseCsv}
                                    onImportCsv={importCoursesCsv}
                                    onRefresh={loadCourses}
                                    onOpenOfferings={() => { setTab('offerings'); setError(''); setNotice(''); }}
                                    onCreateOffering={() => { setTab('createOffering'); setError(''); setNotice(''); }}
                                    onClearFeedback={() => { setError(''); setNotice(''); }}
                                  />
                                ) :

                                  <section className={activeStudent ? 'student-record-view' : 'student-management'}>
                                    {!activeStudent && <section className="student-search-panel directory-search" role="search" aria-labelledby="student-search-title">
                                      <div className="student-search-heading">
                                        <h2 id="student-search-title"><label htmlFor="student-search-input">Find students</label></h2>
                                        <span className="term-badge"><Icon name="calendar" size={14} />
                                          {studentsTerm ? `${studentsTerm.season} ${studentsTerm.year} · ${studentsTerm.termCode}` : 'No current term'}
                                        </span>
                                      </div>
                                      <form className="search-bar-row" onSubmit={event => {
                                        event.preventDefault();
                                        if (!busy) applyStudentFilters({ ...filters, search: studentSearchInput });
                                      }}>
                                        <div className="search-input-wrapper">
                                          <Icon name="search" className="search-icon" size={18} />
                                          <input
                                            id="student-search-input"
                                            className="search-input-field"
                                            type="search"
                                            placeholder="ID, name, or email"
                                            value={studentSearchInput}
                                            onChange={event => setStudentSearchInput(event.target.value)}
                                          />
                                          {(studentSearchInput || filters.search) && (
                                            <ActionButton
                                              type="button"
                                              className="clear-search-btn"
                                              aria-label="Clear search"
                                              title="Clear search"
                                              disabled={busy}
                                              onClick={() => {
                                                setStudentSearchInput('');
                                                applyStudentFilters({ ...filters, search: '' });
                                              }}
                                            >
                                              <Icon name="close" size={16} />
                                            </ActionButton>
                                          )}
                                        </div>
                                        <button type="submit" className="primary search-btn" disabled={busy}>Search</button>
                                      </form>
                                    </section>}

                                    {!activeStudent && <StudentDirectoryFilters groups={studentFilterGroups} quickFields={quickStudentFilters}
                                      values={filters} directoryPath="/students" search={filters.search} busy={busy}
                                      onApply={selected => applyStudentFilters({ ...filters, ...selected })} />}

                                    {viewingStudentHistory ? (
                                      // REQ 54: Coordinators may view any advising student's academic history.
                                      <AcademicHistory key={activeStudent.student._id} path={'/academic-history/students/' + activeStudent.student._id} onError={handleError} showMandatoryCandidates />
                                    ) : activeStudent ? (
                                      <StudentProfileView record={activeStudent} headingRef={pageHeading} workflowStatus={displayStatus(activeStudent.student.workflowStatus)}
                                        standingClass={standingBadgeClass(activeStudent.student.academicStanding)}
                                        workflowClass={statusBadgeClass(activeStudent.student.workflowStatus)} scheduleActions={<>
                                          <ActionButton type="button" className="secondary" icon="calendar" onClick={() => {
                                            setScheduleStudentId(activeStudent.student.studentId); setTab('weeklySchedule'); setError(''); setNotice('');
                                          }}>View weekly schedule</ActionButton>
                                          {coordinatorAdvisingStudent && <>
                                            <ActionButton type="button" className="secondary" icon="edit" showLabel onClick={() => {
                                              setAdvisingDraftStudentId(activeStudent.student._id); setTab('advisingDraft'); setError(''); setNotice('');
                                            }}>Edit draft schedule</ActionButton>
                                            <ActionButton type="button" className="secondary" icon="book" onClick={() => setStudentHistoryOpen(true)}>View academic history</ActionButton>
                                          </>}
                                        </>}>
                                        {activeStudent.student.studentType === 'Advising' && <AdvisingSummary studentId={activeStudent.student._id} />}
                                        {coordinatorAdvisingStudent && (
                                          <section className="student-profile-panel student-profile-management" aria-labelledby="student-advisor-assignment-title">
                                            <h2 id="student-advisor-assignment-title">Advisor assignment</h2>
                                            <form className="advisor-form" onSubmit={assignAdvisor}>
                                              <label htmlFor="assignment-advisor">{activeStudent.student.assignedAdvisor ? 'Reassign advisor' : 'Assign advisor'}</label>
                                              <div className="advisor-input-row">
                                                <select id="assignment-advisor" required disabled={busy} value={assignmentAdvisorId} onChange={event => setAssignmentAdvisorId(event.target.value)}>
                                                  <option value="">Choose an active advisor</option>
                                                  {advisors.filter(advisor => advisor.accountStatus === 'Active').map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
                                                </select>
                                                <ActionButton className="primary" disabled={busy || !assignmentAdvisorId || assignmentAdvisorId === activeStudent.student.assignedAdvisor?._id}>
                                                  {busy ? 'Saving…' : 'Save advisor assignment'}
                                                </ActionButton>
                                              </div>
                                              {!advisors.some(advisor => advisor.accountStatus === 'Active') && <p className="field-hint">Add an active advisor from the Advisors tab first.</p>}
                                              <p className="field-hint">Reassignment preserves the student's schedule, requests, plans and advisor history.</p>
                                            </form>
                                          </section>
                                        )}
                                        {profile.role === 'Administrator' && (
                                          <section className="student-profile-panel student-profile-management" aria-labelledby="student-account-access-title">
                                            <h2 id="student-account-access-title">Account access</h2>
                                            <ActionButton
                                              id="toggle-account-status-btn"
                                              className={activeStudent.user.accountStatus === 'Active' ? 'danger' : 'primary'}
                                              disabled={busy}
                                              onClick={() => toggleAccountStatus(activeStudent.user.id, activeStudent.user.accountStatus)}
                                            >
                                              {activeStudent.user.accountStatus === 'Active' ? 'Deactivate account' : 'Activate account'}
                                            </ActionButton>
                                            <p className="field-hint">
                                              {activeStudent.user.accountStatus === 'Active'
                                                ? 'Deactivating prevents login but preserves all academic, scheduling and audit history.'
                                                : 'Activating allows the user to log in again.'}
                                            </p>
                                          </section>
                                        )}
                                        {activeStudent.student.studentType === 'Advising' && canAccessPage(profile, 'scheduleActivity') &&
                                          <Suspense fallback={<LoadingIndicator label="Loading schedule activity" />}>
                                            <ScheduleActivityHistory key={activeStudent.student._id} studentId={activeStudent.student._id} showFilters={false} />
                                          </Suspense>}
                                      </StudentProfileView>
                                    ) : (
                                      <section className="student-results" aria-labelledby="student-results-title" aria-busy={busy}>
                                        <div className="student-results-heading">
                                          <h2 id="student-results-title">Results</h2>
                                          {busy ? <LoadingIndicator label="Loading students" variant="inline" /> :
                                            <span className="results-count-badge" role="status">{students.length} {students.length === 1 ? 'student' : 'students'} shown</span>}
                                        </div>
                                        {students.length > 0 && <>
                                          <p className="student-results-scroll-hint">Scroll for more columns</p>
                                          <div className="student-directory" tabIndex={0} role="region" aria-label="Student results table">
                                            <table className="student-table">
                                              <thead>
                                                <tr>
                                                  <th scope="col" className="student-identity-column">Student</th>
                                                  <th scope="col">Type</th>
                                                  <th scope="col">Major</th>
                                                  <th scope="col">Semester</th>
                                                  <th scope="col">Standing</th>
                                                  <th scope="col">Assigned Advisor</th>
                                                  <th scope="col">Workflow Status</th>
                                                  <th scope="col">Blocking Step</th>
                                                  <th scope="col">Last Update</th>
                                                  <th scope="col">Account</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                {students.map(s => (
                                                  <tr key={s._id}>
                                                    <td className="student-identity-column">
                                                      <div className="student-identity">
                                                        <ActionButton type="button" className="student-link" disabled={busy} onClick={() => selectStudent(s._id)}
                                                          aria-label={`Open details for ${s.user.fullName} (${s.studentId})`}>
                                                          {s.user.fullName}<Icon name="chevron" size={13} />
                                                        </ActionButton>
                                                        <span className="student-id-pill">{s.studentId}</span>
                                                        <a className="email-link" href={'mailto:' + s.user.email}>{s.user.email}</a>
                                                      </div>
                                                    </td>
                                                    <td>
                                                      <span className={`status-badge ${s.studentType === 'Advising' ? 'badge-type-advising' : 'badge-type-normal'}`}>
                                                        {s.studentType}
                                                      </span>
                                                    </td>
                                                    <td><span className="major-tag">{s.major}</span></td>
                                                    <td>{s.currentSemester != null ? `Sem ${s.currentSemester}` : '—'}</td>
                                                    <td>
                                                      <span className={`status-badge ${standingBadgeClass(s.academicStanding)}`}>
                                                        {s.academicStanding || 'Good'}
                                                      </span>
                                                    </td>
                                                    <td>
                                                      {s.studentType === 'Advising' ? (
                                                        s.assignedAdvisor?.fullName ? (
                                                          <div className="advisor-cell">
                                                            <span className="advisor-name">{s.assignedAdvisor.fullName}</span>
                                                            <span className="advisor-email">{s.assignedAdvisor.email}</span>
                                                          </div>
                                                        ) : (
                                                          <span className="unassigned-text">Not assigned</span>
                                                        )
                                                      ) : (
                                                        <span className="muted">Not applicable</span>
                                                      )}
                                                    </td>
                                                    <td>
                                                      <span className={`status-badge ${statusBadgeClass(s.workflowStatus)}`}>
                                                        {displayStatus(s.workflowStatus)}
                                                      </span>
                                                    </td>
                                                    <td>
                                                      {s.blockingStep ? (
                                                        <span className="blocking-step-badge">{s.blockingStep}</span>
                                                      ) : (
                                                        <span className="muted">None</span>
                                                      )}
                                                    </td>
                                                    <td>
                                                      <time dateTime={s.lastUpdatedAt || undefined}>
                                                        {s.lastUpdatedAt ? new Date(s.lastUpdatedAt).toLocaleString('en-GB') : 'Not recorded'}
                                                      </time>
                                                    </td>
                                                    <td>
                                                      <span className={`status-badge ${s.user.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                                                        {s.user.accountStatus}
                                                      </span>
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        </>}
                                        {!students.length && !busy && (
                                          <div className="empty">
                                            <h3>No students found</h3>
                                            <p>No students match your search query or selected filter criteria.</p>
                                            <ActionButton type="button" className="secondary empty-reset-btn" onClick={handleClearFilters}>
                                              Reset Filters & Search
                                            </ActionButton>
                                          </div>
                                        )}
                                        {studentCursor && (
                                          <div className="load-more-container">
                                            <ActionButton className="secondary" disabled={busy} onClick={() => loadStudents(studentCursor)}>
                                              Load More Students
                                            </ActionButton>
                                          </div>
                                        )}
                                      </section>
                                    )}
                                  </section>}
        </Suspense>
      </section >
    </main >}
  </div >;
}
export default App;
