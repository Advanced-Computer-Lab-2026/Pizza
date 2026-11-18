import AdvisingSummary from './AdvisingSummary';
import ActionButton from './ui/ActionButton';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { googleCalendarError } from './googleCalendarFeedback';
import { emptyNotificationFeed, mergeNotificationPage, markNotificationRead, startNotificationPolling } from './notificationFeed';
import FeedbackLayer from './ui/FeedbackLayer';
import WorkspaceOverview from './WorkspaceOverview';
import NotificationCenter from './NotificationCenter';
import WorkspaceSearch from './ui/WorkspaceSearch';
import StaffAccountStatus from './StaffAccountStatus';
import Breadcrumbs from './ui/Breadcrumbs';
import { canAccessPage, navigationGroupsFor } from './workspaceNavigation';
import { askToConfirm, showToast } from './ui/feedback';
import Icon from './ui/Icon';
import DraftBar from './ui/DraftBar';
import { useLocalDraft } from './ui/useLocalDraft';
import './App.css';
import './design.css';
import './workspace.css';
import './theme.css';
import './portalExperience.css';

const AdvisingRequests = lazy(() => import('./AdvisingRequests'));
const ExitExamRequests = lazy(() => import('./ExitExamRequests'));
const SubmittedGraduationPlans = lazy(() => import('./SubmittedGraduationPlans'));
const StudentExitExamRequests = lazy(() => import('./StudentExitExamRequests'));
const MyGraduationPlan = lazy(() => import('./MyGraduationPlan'));
const PendingWorkDashboard = lazy(() => import('./PendingWorkDashboard'));
const FinancialRecords = lazy(() => import('./FinancialRecords'));
const ScheduleActivityHistory = lazy(() => import('./ScheduleActivityHistory'));
const CourseOfferingCreate = lazy(() => import('./CourseOfferingCreate'));
const CourseOfferingsView = lazy(() => import('./CourseOfferingsView'));
const ScheduleTemplatesView = lazy(() => import('./ScheduleTemplatesView'));
const WeeklySchedule = lazy(() => import('./WeeklySchedule'));
const WalletView = lazy(() => import('./WalletView'));
const AdvisingStudentsView = lazy(() => import('./AdvisingStudentsView'));
const AcademicHistory = lazy(() => import('./AcademicHistory'));
const SchedulingPreferences = lazy(() => import('./SchedulingPreferences'));
const AdvisingDraftSchedule = lazy(() => import('./AdvisingDraftSchedule'));

const pageTitles = {
  myExitExams: 'My exit-exam requests',
  myGraduationPlan: 'My graduation plan',
  exitExams: 'Exit-exam requests',
  submittedGraduationPlans: 'Graduation plans',
  financialRecords: 'Extra-hours financial records',
  scheduleActivity: 'Schedule activity history',
  pendingWorkDashboard: 'Pending work',
  home: 'Home',
  profile: 'My profile', weeklySchedule: 'Weekly schedule', wallet: 'My wallet',
  academicHistory: 'My academic history', schedulingPreferences: 'Scheduling preferences',
  advisingRequests: 'Advising requests', advisingStudents: 'Advising students', advisingDraft: 'Advising draft schedule',
  notifications: 'Notifications', academicTerms: 'Academic terms', courses: 'Course catalogue',
  createOffering: 'Create course offering', offerings: 'Course offerings',
  standardSchedules: 'Standard schedules', advisors: 'Advisor management', students: 'Students'
};

const pageDescriptions = {
  myExitExams: 'View the status and Coordinator response for exit-exam requests submitted for you.',
  myGraduationPlan: 'View your graduation plan after it has been accepted by the Coordinator.',
  exitExams: 'Track exit-exam requests and review Coordinator decisions.',
  submittedGraduationPlans: 'View submitted graduation plans and their current status.',
  scheduleActivity: 'Processing and reopening actions for all advising students, newest first.',
  pendingWorkDashboard: 'Review student workflow status, blockers, and requests awaiting action.',
  home: 'Your academic workspace, with the tools and next steps for your role.',
  profile: 'Your university account and academic information.',
  weeklySchedule: 'Your current term, weekly meetings and available days off.',
  wallet: 'Your wallet balance, refund credits and payment debits.',
  academicHistory: 'Completed courses, current courses and remaining courses.',
  schedulingPreferences: 'Set preferred days, times, groups and days off before the advising deadline.',
  advisingRequests: 'Track academic approvals, review removal requests and settle approved extra hours.',
  advisingStudents: 'Review assigned students, workflow status and next steps.',
  advisingDraft: 'Prepare an advising schedule with clear academic and timing checks.',
  notifications: 'Updates for your university account, all in one place.',
  academicTerms: 'Set teaching periods and the dates that guide registration and advising.',
  courses: 'Manage the university course catalogue and published offerings.',
  createOffering: 'Set up instructors, eligible groups and weekly meetings.',
  offerings: 'Inspect instructors, study groups and weekly meeting slots.',
  standardSchedules: 'Build schedule templates and assign normal student groups.',
  advisors: 'Manage the advisors who support students through scheduling.',
  students: 'Search and manage students across the university.'
};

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

  const [tab, setTab] = useState(() => {
    const params = new URLSearchParams(window.location.search);

    if (/^[a-f\d]{24}$/i.test(params.get('payment_request') || '')) {
      return 'advisingRequests';
    }

    return params.has('google_calendar') ? 'weeklySchedule' : 'home';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (window.matchMedia('(max-width: 800px)').matches) return true;
    try { return localStorage.getItem('guc:sidebar-collapsed') === 'true'; } catch { return false; }
  });
  const sidebarToggle = useRef(null);
  const [courseEditorOpen, setCourseEditorOpen] = useState(false);
  const [termEditorOpen, setTermEditorOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const pageHeading = useRef(null);
  const [scheduleStudentId, setScheduleStudentId] = useState('');
  const [advisingDraftStudentId, setAdvisingDraftStudentId] = useState('');
  const [notificationFeed, setNotificationFeed] = useState(emptyNotificationFeed);
  const { notifications, nextCursor, unread } = notificationFeed;
  const notificationGeneration = useRef(0);
  const clearNotifications = useCallback(() => {
    notificationGeneration.current++;
    setNotificationFeed(emptyNotificationFeed());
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
  const [studentHistoryOpen, setStudentHistoryOpen] = useState(false);
  const [assignmentAdvisorId, setAssignmentAdvisorId] = useState('');
  const [filters, setFilters] = useState({
    search: '', studentType: '', assignedAdvisor: '', major: '', semester: '', standing: '', workflowStatus: '', blockingStep: '', accountStatus: ''
  });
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
      clearNotifications();
      setMode('login');
      setPassword('');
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
  }, []);

  const notificationAccountId = profile?.id || profile?._id;
  useEffect(() => {
    if (!notificationAccountId) return;
    return startNotificationPolling({
      refresh: isCurrent => loadNotifications(undefined, { background: true, isCurrent }),
      onError: handleError
    });
  }, [notificationAccountId, loadNotifications, handleError]);

  async function login(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email, password } });
      setProfile(data.user); setPassword(''); setTab(/^[a-f\d]{24}$/i.test(new URLSearchParams(window.location.search).get('payment_request') || '') ? 'advisingRequests' : 'home');
      const details = await api('/me');
      setProfile(details.profile);
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function requestCode(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/auth/password-reset/request', { method: 'POST', body: { email } });
      setNotice(data.message); setMode('reset'); setCode(''); setPassword(''); setConfirm('');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function resetPassword(event) {
    event.preventDefault(); setError(''); setNotice('');
    if (password !== confirm) { setError('The passwords do not match.'); return; }
    setBusy(true);
    try {
      const data = await api('/auth/password-reset/confirm', { method: 'POST', body: { email, code, password } });
      setMode('login'); setNotice(data.message); setPassword(''); setConfirm(''); setCode('');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setError('');
    try {
      await api('/auth/logout', { method: 'POST' });
      setProfile(null); clearNotifications(); setPassword('');
      setMode('login'); setNotice('You have been logged out.');
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function refreshNotifications(cursor) {
    setBusy(true); setError('');
    try { await loadNotifications(cursor); } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  async function markRead(id) {
    setBusy(true); setError('');
    try {
      const data = await api('/notifications/' + id + '/read', { method: 'PATCH' });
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

  function handleClearFilters() {
    const emptyFilters = {
      search: '',
      studentType: '',
      assignedAdvisor: '',
      major: '',
      semester: '',
      standing: '',
      workflowStatus: '',
      blockingStep: '',
      accountStatus: ''
    };
    setFilters(emptyFilters);
    setStudents([]);
    setStudentCursor(null);
    loadStudents(null, emptyFilters);
  }

  function handleRemoveFilter(key) {
    const updated = { ...filters, [key]: '' };
    setFilters(updated);
    setStudents([]);
    setStudentCursor(null);
    loadStudents(null, updated);
  }

  const filterFieldLabels = {
    studentType: 'Type',
    assignedAdvisor: 'Advisor',
    major: 'Major',
    semester: 'Semester',
    standing: 'Standing',
    workflowStatus: 'Workflow',
    blockingStep: 'Blocking Step',
    accountStatus: 'Account'
  };

  function formatFilterValue(key, val) {
    if (key === 'assignedAdvisor') {
      if (val === 'unassigned') return 'Unassigned';
      const adv = (filterOptions.advisors.length ? filterOptions.advisors : advisors).find(a => a.id === val);
      return adv ? adv.fullName : val;
    }
    if (key === 'workflowStatus') return displayStatus(val);
    if (key === 'blockingStep' && val.toLowerCase() === 'none') return 'None';
    if (key === 'semester') return `Sem ${val}`;
    return val;
  }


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
    document.title = `${profile ? pageTitles[tab] || 'Academic workspace' : 'Sign in'} · GUC`;
    if (!profile) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    pageHeading.current?.focus({ preventScroll: true });
  }, [tab, profile]);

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

  function toggleSidebar() {
    const collapsed = !sidebarCollapsed;
    setSidebarCollapsed(collapsed);
    if (!collapsed && window.matchMedia('(max-width: 800px)').matches) {
      window.requestAnimationFrame(() => document.querySelector('#workspace-navigation .nav.active, #workspace-navigation .nav')?.focus());
    }
    try { localStorage.setItem('guc:sidebar-collapsed', String(collapsed)); } catch { /* Navigation still works without storage. */ }
  }

  function navigateWorkspace(page) {
    if (!canAccessPage(profile, page)) return;
    setTab(page); setError(''); setNotice('');
    if (window.matchMedia('(max-width: 800px)').matches) setSidebarCollapsed(true);
    if (page === 'weeklySchedule') setScheduleStudentId('');
    if (page === 'students') { setSelectedStudent(null); setStudentHistoryOpen(false); loadStudents(); loadStudentFilterOptions(); }
    if (page === 'courses') loadCourses();
    if (page === 'academicTerms') loadAcademicTerms();
    if (page === 'advisors') loadAdvisors();
    if (page === 'notifications') refreshNotifications();
  }

  // Surface every page-level error and success message as a toast instead of an inline banner.
  useEffect(() => { if (!loading && error) showToast(error, 'error'); }, [error, loading]);
  useEffect(() => { if (!loading && notice) showToast(notice, 'success'); }, [notice, loading]);

  if (loading) return <main className="loading" role="status"><span className="loading-spinner" aria-hidden="true" />Opening your account…</main>;

  return <div className={profile ? `portal has-workspace${sidebarCollapsed ? ' sidebar-collapsed' : ''}` : 'portal auth-portal'}>
    <FeedbackLayer />
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      {profile && <ActionButton ref={sidebarToggle} type="button" className="sidebar-toggle" aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'} title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'} aria-expanded={!sidebarCollapsed} aria-controls="workspace-navigation" onClick={toggleSidebar}><Icon name={sidebarCollapsed ? 'menu' : 'panel'} size={21} /></ActionButton>}
      <ActionButton type="button" className="brand" onClick={() => { if (profile) navigateWorkspace('home'); else switchMode('login'); }}><span className="brand-mark">GUC</span><span className="brand-words"><strong>University Schedule</strong><small>German University in Cairo</small></span></ActionButton>
      {profile && <div className="topbar-account">
        <WorkspaceSearch profile={profile} onNavigate={navigateWorkspace} />
        <ActionButton type="button" className={tab === 'profile' ? 'account-profile active' : 'account-profile'} aria-label={`Open profile for ${profile.fullName}`} aria-current={tab === 'profile' ? 'page' : undefined} title="My profile" onClick={() => navigateWorkspace('profile')}><span className="account-user-icon"><Icon name="user" size={20} /></span><span className="topbar-user"><strong>{profile.fullName}</strong><small>{profile.role}</small></span><Icon name="chevron" size={12} /></ActionButton>
        <ActionButton className="secondary" disabled={busy} onClick={logout}><Icon name="logout" size={16} />Log out</ActionButton>
      </div>}
    </header>
    {!profile ? <main className="auth-layout" id="main-content" tabIndex={-1}>
      <section className="welcome sign-in-cover"><div className="sign-in-cover-copy"><div className="flag-stripe" aria-hidden="true"><i /><i /><i /></div><p>German University in Cairo</p><h1>Your academic workspace</h1>
        <p>Schedules, advising, and academic records in one place.</p></div>
      </section>
      <section className="auth-card" aria-labelledby="auth-title">
        <span className="sign-in-icon"><Icon name="shield" size={22} /></span>
        <h2 id="auth-title">{mode === 'login' ? 'Log in to your account' : mode === 'forgot' ? 'Reset your password' : 'Enter your reset code'}</h2>
        <p className="muted">{mode === 'login' ? 'Use the GUC credentials provided by your university.' : mode === 'forgot' ? 'We will send a one-time code to your GUC email.' : 'The code expires after 10 minutes. Choose a new password below.'}</p>
        <form onSubmit={mode === 'login' ? login : mode === 'forgot' ? requestCode : resetPassword}>
          <label htmlFor="email">GUC email</label>
          <input id="email" name="email" type="email" autoComplete="username" maxLength={254} required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} placeholder="name@student.guc.edu.eg" />
          {mode === 'reset' && <><label htmlFor="code">One-time code</label><input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={e => setCode(e.target.value)} placeholder="6-digit code" /></>}
          {mode !== 'forgot' && <><label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</label><div className="password-control"><input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} minLength={mode === 'reset' ? 12 : 1} maxLength={128} required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" /><button type="button" className="workspace-icon-button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}><Icon name="eye" size={19} /></button></div></>}
          {mode === 'reset' && <><p className="field-hint">Use 12–128 characters.</p><label htmlFor="confirm">Confirm new password</label><input id="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={busy} value={confirm} onChange={e => setConfirm(e.target.value)} /></>}
          <ActionButton className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset code' : 'Save new password'}</ActionButton>
        </form>
        <ActionButton className="text-button" disabled={busy} onClick={() => switchMode(mode === 'login' ? 'forgot' : 'login')}>{mode === 'login' ? 'Forgot your password?' : 'Back to login'}</ActionButton>
        {mode === 'reset' && <ActionButton className="text-button" disabled={busy} onClick={requestCode}>Resend code</ActionButton>}
        <p className="account-note">Accounts are provided by the university. Only active accounts can log in.</p>
      </section>
    </main> : <main className="account-layout">
      <aside id="workspace-navigation" aria-label="Main navigation" onKeyDown={event => {
        if (event.key === 'Escape' && !sidebarCollapsed) { setSidebarCollapsed(true); sidebarToggle.current?.focus(); }
      }}>
        <div className="sidebar-intro"><span className="sidebar-emblem"><Icon name="grid" size={18} /></span><span><strong>Academic workspace</strong><small>{profile.role} portal</small></span></div>
        <nav className="workspace-nav" aria-label="Workspace pages">
          {navigationGroupsFor(profile).map(group => <div className="workspace-nav-group" role="group" aria-label={group.label} key={group.label}><p>{group.label}</p>{group.pages.map(item => <ActionButton type="button" key={item.tab}
            className={(tab === item.tab || (item.tab === 'courses' && ['createOffering', 'offerings'].includes(tab))) ? 'nav active' : 'nav'}
            aria-label={item.label} title={item.label} onClick={() => navigateWorkspace(item.tab)}>
            <Icon name={item.icon} /><span className="nav-label">{item.label}</span>
            {item.tab === 'notifications' && unread > 0 && <span className="badge" aria-label={`${unread} unread notifications`}>{unread}</span>}
          </ActionButton>)}</div>)}
        </nav>
        <div className="sidebar-bottom"><span className="sidebar-tricolor" aria-hidden="true" /><span>German University in Cairo</span></div>
      </aside>
      {!sidebarCollapsed && <button type="button" className="sidebar-backdrop" aria-label="Close navigation overlay" onClick={() => { setSidebarCollapsed(true); sidebarToggle.current?.focus(); }} />}
      <section className="account-content" id="main-content" tabIndex={-1}>
        <div className="workspace-page-heading"><Breadcrumbs items={[
          { label: 'Home', onClick: () => { setTab('home'); setError(''); setNotice(''); } },
          ...(['createOffering', 'offerings'].includes(tab) ? [{ label: 'Course catalogue', onClick: () => { setTab('courses'); loadCourses(); } }] : []),
          ...(tab === 'advisingDraft' ? [{ label: 'Students', onClick: () => setTab(profile.role === 'Advisor' ? 'advisingStudents' : 'students') }] : []),
          ...(tab === 'courses' && courseEditorOpen ? [{ label: 'Course catalogue', onClick: () => setCourseEditorOpen(false) }] : []),
          ...(tab === 'academicTerms' && termEditorOpen ? [{ label: 'Academic terms', onClick: () => setTermEditorOpen(false) }] : []),
          ...(tab !== 'home' ? [{ label: tab === 'courses' && courseEditorOpen ? selectedCourse ? 'Edit course' : 'Create course' : tab === 'academicTerms' && termEditorOpen ? selectedAcademicTerm ? 'Edit academic term' : 'Create academic term' : pageTitles[tab] }] : [])
        ]} />
        <h1 ref={pageHeading} tabIndex={-1}>{tab === 'home' ? `${profile.role === 'Student' && profile.student?.studentType === 'Advising' ? 'Advising student' : profile.role} home` : pageTitles[tab] || 'Students'}</h1>
        {tab !== 'home' && <p className="muted page-description">{pageDescriptions[tab] || pageDescriptions.students}</p>}</div>

        <Suspense fallback={<div className="workspace-page-loading" role="status"><span className="loading-spinner" aria-hidden="true" />Loading this page…</div>}>
        {tab === 'myExitExams' && canAccessPage(profile, tab) ? <StudentExitExamRequests key={profile.id} onError={handleError} onBack={() => setTab('home')} /> :
          tab === 'pendingWorkDashboard' && canAccessPage(profile, tab) ? <PendingWorkDashboard /> :
          tab === 'myGraduationPlan' && canAccessPage(profile, tab) ? <MyGraduationPlan key={profile.id} onError={handleError} onBack={() => setTab('home')} /> :
          tab === 'submittedGraduationPlans' && canAccessPage(profile, tab) ? <SubmittedGraduationPlans key={profile.id} role={profile.role} onError={handleError} /> :
          tab === 'exitExams' && canAccessPage(profile, tab) ? <ExitExamRequests key={profile.id} role={profile.role} onError={handleError} onBack={() => setTab('home')} /> :
          tab === 'financialRecords' && canAccessPage(profile, tab) ? <FinancialRecords role={profile.role} onBack={() => setTab('home')} /> : tab === 'advisingRequests' ? <AdvisingRequests role={profile.role} onError={handleError} onBack={() => setTab('home')} /> : tab === 'wallet' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <WalletView key={profile.id} onError={handleError} /> : tab === 'academicHistory' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <AcademicHistory key={profile.id} path="/academic-history/me" onError={handleError} /> : tab === 'schedulingPreferences' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <SchedulingPreferences draftOwner={profile.id} key={profile.id} onError={handleError} /> : tab === 'advisingStudents' && profile.role === 'Advisor' ? <AdvisingStudentsView
          key={profile.id}
          advisorId={profile.id}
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
        ) : tab === 'scheduleActivity' && canAccessPage(profile, tab) ? <ScheduleActivityHistory />
          : tab === 'weeklySchedule' ? <WeeklySchedule key={`${profile.id}-${scheduleStudentId}`}
            role={profile.role} studentId={scheduleStudentId} onError={handleError} onBack={scheduleStudentId ? () => setTab(profile.role === 'Advisor' ? 'advisingStudents' : 'students') : undefined} /> : ['createOffering', 'offerings'].includes(tab) ? <>
              <ActionButton type="button" className="secondary back-action" onClick={() => { setTab('courses'); setError(''); setNotice(''); loadCourses(); }}><Icon name="arrow" />Return to course catalogue</ActionButton>
              {tab === 'createOffering' ? <CourseOfferingCreate draftOwner={profile.id} onError={handleError} onCancel={() => { setTab('courses'); loadCourses(); }} /> : <CourseOfferingsView draftOwner={profile.id} onError={handleError} />}
            </> : tab === 'standardSchedules' ? <ScheduleTemplatesView draftOwner={profile.id} onError={handleError} /> : tab === 'home' ? <WorkspaceOverview profile={profile} onNavigate={navigateWorkspace} unread={unread} scheduleStatus={displayStatus(profile.student?.scheduleStatus)} /> : tab === 'profile' ? <section className="profile-card">
              <div className="profile-heading"><div className="avatar">{profile.fullName?.split(' ').map(part => part[0]).slice(0, 2).join('')}</div><div><h2>{profile.fullName}</h2><p className="muted">{profile.student ? profile.student.studentType + ' student' : profile.role}</p></div></div>
              <dl className="details"><div><dt>Full name</dt><dd>{profile.fullName}</dd></div><div><dt>GUC email</dt><dd>{profile.email}</dd></div><div><dt>Role</dt><dd>{profile.role}</dd></div>
                {profile.student && <><div><dt>Student ID</dt><dd>{profile.student.studentId}</dd></div><div><dt>Student type</dt><dd>{profile.student.studentType}</dd></div><div><dt>Major</dt><dd>{profile.student.major}</dd></div><div><dt>Current semester</dt><dd>{profile.student.currentSemester}</dd></div><div><dt>Academic standing</dt><dd>{profile.student.academicStanding}</dd></div><div><dt>Assigned advisor</dt><dd>{profile.student.assignedAdvisor ? <>{profile.student.assignedAdvisor.fullName}<br /><a href={'mailto:' + profile.student.assignedAdvisor.email}>{profile.student.assignedAdvisor.email}</a></> : 'Not assigned'}</dd></div><div><dt>Schedule status</dt><dd>{displayStatus(profile.student.scheduleStatus)}</dd></div></>}
              </dl></section> :
              tab === 'notifications' ? <NotificationCenter key={profile.id} notifications={notifications} unread={unread} busy={busy} nextCursor={nextCursor} onRefresh={refreshNotifications} onMarkRead={markRead} /> :
                tab === 'advisors' ? <section className="advisor-management">
                  {profile.role === 'Administrator' && <StaffAccountStatus accountId={profile.id} onChange={loadAdvisors} onSessionError={handleError} />}
                  <div className="add-advisor-card">
                    <h2>Add an Advisor</h2>
                    <p className="muted">Enter the advisor's GUC staff email address (@guc.edu.eg) to look up their account and add them to the advising system.</p>

                    <form onSubmit={handleAddAdvisor} className="advisor-form">
                      <label htmlFor="advisor-email">Advisor GUC Email</label>
                      <div className="advisor-input-row">
                        <input
                          id="advisor-email"
                          type="email"
                          placeholder="e.g. tarek.mahmoud@guc.edu.eg"
                          value={advisorEmail}
                          disabled={busy}
                          onChange={e => handleAdvisorEmailChange(e.target.value)}
                          required
                        />
                        <ActionButton
                          type="submit"
                          className="primary"
                          disabled={busy || !lookupUser || (lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem)}
                          title={!lookupUser ? 'Enter a GUC staff email and wait for account lookup' : lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem ? 'This advisor is already in the advising system' : undefined}
                        >
                          {busy ? 'Adding…' : 'Add to Advising System'}
                        </ActionButton>
                      </div>

                      {lookupBusy && <p className="field-hint">Looking up staff member…</p>}
                      {lookupError && <p className="field-hint" style={{ color: 'var(--danger)' }}>{lookupError}</p>}

                      {lookupUser && (
                        <div className="advisor-preview-box">
                          <div className="preview-header">
                            <span className="preview-label">Advisor Details</span>
                            <span className={`status-badge ${lookupUser.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                              {lookupUser.accountStatus}
                            </span>
                          </div>
                          <div className="preview-name">
                            <strong>Full Name:</strong> <span>{lookupUser.fullName}</span>
                          </div>
                          <div className="preview-meta">
                            <span><strong>Email:</strong> {lookupUser.email}</span>
                            <span><strong>System Status:</strong> {lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem ? 'Already in Advising System' : 'Eligible to Add (Account will be created/activated)'}</span>
                          </div>
                          {lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem ? (
                            <div style={{ marginTop: '14px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                              <ActionButton
                                type="button"
                                className="danger"
                                disabled={busy}
                                onClick={() => handleRemoveAdvisor(lookupUser.email, lookupUser.fullName)}
                              >
                                Remove from Advising System
                              </ActionButton>
                              <span className="field-hint" style={{ margin: 0 }}>Past schedule activity history will be retained.</span>
                            </div>
                          ) : (
                            <p className="field-hint preview-success-hint">
                              Click "Add to Advising System" to create this account with a generated password and notify them via email.
                            </p>
                          )}
                        </div>
                      )}
                    </form>

                    {createdCredentials && (
                      <div className="advisor-preview-box advisor-created">
                        <div className="preview-header">
                          <span className="preview-label">Advisor account created and added</span>
                          <ActionButton className="text-button" onClick={() => setCreatedCredentials(null)}>Dismiss</ActionButton>
                        </div>
                        <p className="muted">
                          The account was created. Keep the generated credentials secure and check that the advisor received their invitation.
                        </p>
                        <div className="preview-name">
                          <strong>Full Name:</strong> <span>{createdCredentials.fullName}</span>
                        </div>
                        <div className="preview-meta" style={{ flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
                          <span><strong>Login Email:</strong> <code>{createdCredentials.email}</code></span>
                          <span><strong>Generated Password:</strong> <code>{createdCredentials.password}</code></span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="advisors-list-section">
                    <div className="list-heading">
                      <h2>Active Advisors in Advising System ({advisors.length})</h2>
                      <ActionButton className="secondary" disabled={busy} onClick={loadAdvisors}>Refresh List</ActionButton>
                    </div>

                    {!advisors.length ? (
                      <div className="empty">
                        <h2>No advisors in advising system</h2>
                        <p>Add an advisor using the form above.</p>
                      </div>
                    ) : (
                      <div className="table-container">
                        <table className="management-table">
                          <thead>
                            <tr>
                              <th scope="col">Full Name</th>
                              <th scope="col">GUC Email</th>
                              <th scope="col">Advising Status</th>
                              <th scope="col">Account</th>
                              <th scope="col">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {advisors.map(adv => (
                              <tr key={adv.id}>
                                <td><strong>{adv.fullName}</strong></td>
                                <td>{adv.email}</td>
                                <td><span className="status-badge badge-active">In Advising System</span></td>
                                <td>
                                  <span className={`status-badge ${adv.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                                    {adv.accountStatus}
                                  </span>
                                </td>
                                <td>
                                  <ActionButton
                                    className="secondary danger"
                                    style={{ padding: '6px 14px', fontSize: '12px' }}
                                    disabled={busy}
                                    onClick={() => handleRemoveAdvisor(adv.email, adv.fullName)}
                                  >
                                    Remove
                                  </ActionButton>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </section> :

                  tab === 'academicTerms' ? (
                    <section className="academic-terms-management">
                      {termEditorOpen && <form id="term-editor"
                        onSubmit={selectedAcademicTerm ? updateAcademicTerm : createAcademicTerm}
                        className="advisor-form term-form"
                      >
                        <ActionButton type="button" className="secondary back-action" onClick={() => setTermEditorOpen(false)}>Back to academic term list</ActionButton><h2>{selectedAcademicTerm ? 'Edit academic term' : 'Create academic term'}</h2>
                        <p className="muted">Set the term calendar and advising dates before scheduling begins.</p><DraftBar controller={termDraft} value={academicTermForm} onRestore={setAcademicTermForm} disabled={busy} />

                        <div className="filters-grid">
                          <div>
                            <label htmlFor="term-year">Year</label>
                            <input
                              id="term-year"
                              type="number"
                              min="2000"
                              value={academicTermForm.year}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  year: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="term-season">Season</label>
                            <select
                              id="term-season"
                              value={academicTermForm.season}
                              disabled={busy}
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  season: e.target.value
                                })
                              }
                            >
                              <option value="Winter">Winter</option>
                              <option value="Spring">Spring</option>
                              <option value="Summer">Summer</option>
                            </select>
                          </div>

                          <div>
                            <label htmlFor="term-code">Term Code</label>
                            <input
                              id="term-code"
                              type="text"
                              placeholder="e.g. FALL2027"
                              value={academicTermForm.termCode}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  termCode: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="term-start">Term Start</label>
                            <input
                              id="term-start"
                              type="date"
                              value={academicTermForm.termStart}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  termStart: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="term-end">Term End</label>
                            <input
                              id="term-end"
                              type="date"
                              value={academicTermForm.termEnd}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  termEnd: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="teaching-start">Teaching Start</label>
                            <input
                              id="teaching-start"
                              type="date"
                              value={academicTermForm.teachingStart}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  teachingStart: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="teaching-end">Teaching End</label>
                            <input
                              id="teaching-end"
                              type="date"
                              value={academicTermForm.teachingEnd}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  teachingEnd: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="advising-deadline">Advising Deadline</label>
                            <input
                              id="advising-deadline"
                              type="date"
                              value={academicTermForm.advisingDeadline}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  advisingDeadline: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label htmlFor="swap-deadline">
                              Whole-Schedule Swap Deadline
                            </label>
                            <input
                              id="swap-deadline"
                              type="date"
                              value={academicTermForm.swapDeadline}
                              disabled={busy}
                              required
                              onChange={e =>
                                setAcademicTermForm({
                                  ...academicTermForm,
                                  swapDeadline: e.target.value
                                })
                              }
                            />
                          </div>
                        </div>

                        <p id="term-save-reason" className="field-hint" role="status">{termInvalidReason}</p><div className="form-actions"><ActionButton className="primary" type="submit" disabled={busy || Boolean(termInvalidReason)} title={termInvalidReason || undefined} aria-describedby="term-save-reason">
                          {busy
                            ? selectedAcademicTerm ? 'Updating…' : 'Creating…'
                            : selectedAcademicTerm ? 'Update Academic Term' : 'Create Academic Term'}
                        </ActionButton>
                          <ActionButton
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => {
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
                              setError('');
                              setNotice('');
                            }}
                          >
                            Cancel and return to list
                          </ActionButton>
                        </div>
                      </form>}
                      <div className="list-heading"><div><h2>Academic terms</h2>
                        <p className="muted">
                          Manage academic terms and their important dates.
                        </p>
                      </div><ActionButton type="button" className="primary" onClick={() => { setSelectedAcademicTerm(null); setAcademicTermForm({ year: '', season: 'Winter', termCode: '', termStart: '', termEnd: '', teachingStart: '', teachingEnd: '', advisingDeadline: '', swapDeadline: '' }); setTermEditorOpen(true); }}>Create academic term</ActionButton>

                        <ActionButton
                          className="secondary"
                          disabled={busy}
                          onClick={loadAcademicTerms}
                        >
                          Refresh
                        </ActionButton>
                      </div>

                      <div className="catalogue-filter" role="search" aria-label="Find academic terms">
                        <label htmlFor="term-search">Search academic terms
                          <input id="term-search" type="search" placeholder="Code, year or season" value={termSearch} onChange={event => setTermSearch(event.target.value)} />
                        </label>
                        <span className="catalogue-count" role="status">{visibleAcademicTerms.length} of {academicTerms.length} terms</span>
                      </div>

                      {termListLoading ? <p role="status">Loading academic terms…</p> : !visibleAcademicTerms.length ? (
                        <div className="empty">
                          <h2>{academicTerms.length ? 'No matching terms' : 'No academic terms found'}</h2>
                          <p>{academicTerms.length ? 'Try another code, year or season.' : 'Create an academic term to get started.'}</p>
                        </div>
                      ) : (
                        <div className="table-container">
                          <table className="management-table">
                            <thead>
                              <tr>
                                <th scope="col">Term</th>
                                <th scope="col">Season</th>
                                <th scope="col">Term Start</th>
                                <th scope="col">Term End</th>
                                <th scope="col">Teaching Period</th>
                                <th scope="col">Advising Deadline</th>
                                <th scope="col">Swap Deadline</th>
                                <th scope="col">Action</th>
                              </tr>
                            </thead>

                            <tbody>
                              {visibleAcademicTerms.map(term => (
                                <tr key={term._id}>
                                  <td>
                                    <strong>{term.termCode}</strong>
                                    <br />
                                    {term.year}
                                  </td>

                                  <td>{term.season}</td>

                                  <td>
                                    {new Date(term.termStart).toLocaleDateString()}
                                  </td>

                                  <td>
                                    {new Date(term.termEnd).toLocaleDateString()}
                                  </td>

                                  <td>
                                    {new Date(term.teachingStart).toLocaleDateString()}
                                    {' → '}
                                    {new Date(term.teachingEnd).toLocaleDateString()}
                                  </td>

                                  <td>
                                    {new Date(term.advisingDeadline).toLocaleDateString()}
                                  </td>

                                  <td>
                                    {new Date(term.swapDeadline).toLocaleDateString()}
                                  </td>


                                  <td>
                                    <ActionButton
                                      className="secondary"
                                      disabled={busy}
                                      onClick={() => {
                                        setTermEditorOpen(true); setSelectedAcademicTerm(term);
                                        setAcademicTermForm({
                                          year: term.year,
                                          season: term.season,
                                          termCode: term.termCode,
                                          termStart: term.termStart.slice(0, 10),
                                          termEnd: term.termEnd.slice(0, 10),
                                          teachingStart: term.teachingStart.slice(0, 10),
                                          teachingEnd: term.teachingEnd.slice(0, 10),
                                          advisingDeadline: term.advisingDeadline.slice(0, 10),
                                          swapDeadline: term.swapDeadline.slice(0, 10)
                                        });
                                      }}
                                    >
                                      <Icon name="edit" size={14} /> Edit
                                    </ActionButton>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  ) :

                    tab === 'courses' ? (
                      <section className="course-catalogue">
                        <div className="list-heading">
                          <div>
                            <h2>Course Catalogue</h2>
                            <p className="muted">
                              View all courses available in the university catalogue.
                            </p>
                          </div>

                          <div className="offering-actions">
                            <ActionButton type="button" className="primary" disabled={busy} onClick={() => { setSelectedCourse(null); setCourseForm({ courseCode: '', title: '', credits: '', courseType: 'Core', faculty: '', major: '', recommendedSemester: '', offeringSeason: 'Winter', restrictedWith: [], prerequisites: '' }); setCourseEditorOpen(true); }}>Create course</ActionButton>
                            <ActionButton type="button" className="secondary" disabled={busy} onClick={() => setCsvImportOpen(true)}>Import CSV</ActionButton>
                            {profile.role === 'Administrator' && <ActionButton
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={() => { setTab('offerings'); setError(''); setNotice(''); }}
                            >
                              View course offerings
                            </ActionButton>}
                            {profile.role === 'Administrator' && <ActionButton
                              type="button"
                              className="primary"
                              disabled={busy}
                              onClick={() => { setTab('createOffering'); setError(''); setNotice(''); }}
                            >
                              Create course offering
                            </ActionButton>}
                            <ActionButton
                              type="button"
                              className="secondary"
                              disabled={busy}
                              onClick={loadCourses}
                            >
                              Refresh
                            </ActionButton>
                          </div>
                        </div>

                        {courseEditorOpen && <form id="course-editor"
                          onSubmit={selectedCourse ? updateCourse : createCourse}
                          className="advisor-form catalogue-form"
                        >
                          <ActionButton type="button" className="secondary back-action" onClick={() => setCourseEditorOpen(false)}>Back to course list</ActionButton><h2>{selectedCourse ? 'Edit Course' : 'Create Course'}</h2>
                          <p className="muted">Keep catalogue details clear for students and advisors planning a term.</p><DraftBar controller={courseDraft} value={courseForm} onRestore={setCourseForm} disabled={busy} />

                          <div className="filters-grid">
                            <div>
                              <label htmlFor="course-code">Course Code</label>
                              <input
                                id="course-code"
                                type="text"
                                placeholder="e.g. CS404"
                                value={courseForm.courseCode}
                                disabled={busy}
                                required
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    courseCode: e.target.value
                                  })
                                }
                              />
                            </div>

                            <div>
                              <label htmlFor="course-title">Course Name</label>
                              <input
                                id="course-title"
                                type="text"
                                placeholder="e.g. Database Systems"
                                value={courseForm.title}
                                disabled={busy}
                                required
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    title: e.target.value
                                  })
                                }
                              />
                            </div>

                            <div>
                              <label htmlFor="course-credits">Credit Hours</label>
                              <input
                                id="course-credits"
                                type="number"
                                min="1"
                                value={courseForm.credits}
                                disabled={busy}
                                required
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    credits: e.target.value
                                  })
                                }
                              />
                            </div>

                            <div>
                              <label htmlFor="course-type">Course Type</label>
                              <select
                                id="course-type"
                                value={courseForm.courseType}
                                disabled={busy}
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    courseType: e.target.value
                                  })
                                }
                              >
                                <option value="Core">Core</option>
                                <option value="Elective">Elective</option>
                                <option value="Huma">Huma</option>
                              </select>
                            </div>

                            <div>
                              <label htmlFor="course-faculty">Faculty (optional)</label>
                              <input
                                id="course-faculty"
                                type="text"
                                placeholder="e.g. MET"
                                value={courseForm.faculty}
                                disabled={busy}
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    faculty: e.target.value
                                  })
                                }
                              />
                            </div>

                            <div>
                              <label htmlFor="course-major">Major (optional)</label>
                              <input
                                id="course-major"
                                type="text"
                                placeholder="e.g. Computer Science"
                                value={courseForm.major}
                                disabled={busy}
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    major: e.target.value
                                  })
                                }
                              />
                            </div>

                            <div>
                              <label htmlFor="course-semester">Recommended Semester</label>
                              <input
                                id="course-semester"
                                type="number"
                                min="1"
                                value={courseForm.recommendedSemester}
                                disabled={busy}
                                required
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    recommendedSemester: e.target.value
                                  })
                                }
                              />
                            </div>

                            <div>
                              <label htmlFor="course-season">Offering Season</label>
                              <select
                                id="course-season"
                                value={courseForm.offeringSeason}
                                disabled={busy}
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    offeringSeason: e.target.value
                                  })
                                }
                              >
                                <option value="Winter">Winter</option>
                                <option value="Spring">Spring</option>
                                <option value="Summer">Summer</option>
                              </select>
                            </div>

                            <div>
                              <label htmlFor="course-prerequisites">
                                Prerequisites
                              </label>
                              <input
                                id="course-prerequisites"
                                type="text"
                                placeholder="e.g. CS101, MATH101"
                                value={courseForm.prerequisites}
                                disabled={busy}
                                onChange={e =>
                                  setCourseForm({
                                    ...courseForm,
                                    prerequisites: e.target.value
                                  })
                                }
                              />
                            </div>
                          </div>

                          <label>Restricted course pairs (CS, Math or Physics)
                            <select multiple value={courseForm.restrictedWith || []} disabled={busy} onChange={e => setCourseForm({ ...courseForm, restrictedWith: Array.from(e.target.selectedOptions, option => option.value) })}>
                              {courses.filter(c => c._id !== selectedCourse?._id).map(c => <option key={c._id} value={c._id}>{c.courseCode} · {c.title}</option>)}
                            </select><span className="field-hint">Select the catalogue courses that may not be taken together with this course. Hold Ctrl or Command to select or clear multiple options.</span>
                          </label>
                          <p id="course-save-reason" className="field-hint" role="status">{courseInvalidReason}</p>
                          <div className="form-actions"><ActionButton className="primary" type="submit" disabled={busy || Boolean(courseInvalidReason)} title={courseInvalidReason || undefined} aria-describedby="course-save-reason">
                            {busy
                              ? selectedCourse
                                ? 'Updating…'
                                : 'Creating…'
                              : selectedCourse
                                ? 'Update Course'
                                : 'Create Course'}
                          </ActionButton>
                            <ActionButton type="button" className="secondary" disabled={busy} onClick={() => {
                              setCourseEditorOpen(false); setSelectedCourse(null);
                              setCourseForm({ courseCode: '', title: '', credits: '', courseType: 'Core', faculty: '', major: '', recommendedSemester: '', offeringSeason: 'Winter', restrictedWith: [], prerequisites: '' });
                              setError(''); setNotice('');
                            }}>Cancel and return to list</ActionButton></div>
                        </form>}
                        {csvImportOpen && <div className="advisor-form"><h2>Import courses from CSV</h2><ActionButton type="button" className="secondary" onClick={() => setCsvImportOpen(false)}>Cancel and return to list</ActionButton>

                          <label htmlFor="course-csv">Course catalogue CSV file</label>
                          <input
                            id="course-csv"
                            type="file"
                            accept=".csv"
                            disabled={busy}
                            onChange={e => {
                              setCsvFile(e.target.files[0] || null);
                              setCsvValidation(null);
                              setError('');
                              setNotice('');
                            }}
                          />

                          <ActionButton
                            className="primary"
                            type="button"
                            disabled={busy || !csvFile}
                            title={!csvFile ? 'Choose a CSV file before validation' : undefined}
                            onClick={validateCourseCsv}
                          >
                            {busy ? 'Validating…' : 'Validate CSV'}
                          </ActionButton>

                          {csvValidation && (
                            <div className="form-message">
                              {csvValidation.valid ? (
                                <p>
                                  CSV is valid. {csvValidation.rows?.length || 0} course(s) are ready
                                  to import.
                                </p>
                              ) : (
                                <div>
                                  <p>CSV has validation errors:</p>

                                  <ul>
                                    {csvValidation.errors?.map((item, index) => (
                                      <li key={index}>
                                        Row {item.row}: {item.message}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}


                          {csvValidation?.valid && (
                            <ActionButton
                              className="primary"
                              type="button"
                              disabled={busy}
                              onClick={importCoursesCsv}
                            >
                              {busy ? 'Importing…' : 'Import Courses'}
                            </ActionButton>
                          )}
                        </div>}

                        <div className="catalogue-filter" role="search" aria-label="Find courses">
                          <label htmlFor="catalogue-search">Search courses
                            <input id="catalogue-search" type="search" placeholder="Code, title, faculty or major" value={courseSearch} onChange={event => setCourseSearch(event.target.value)} />
                          </label>
                          <label htmlFor="catalogue-type">Course type
                            <select id="catalogue-type" value={courseTypeFilter} onChange={event => setCourseTypeFilter(event.target.value)}>
                              <option value="">All types</option><option value="Core">Core</option><option value="Elective">Elective</option><option value="Huma">Huma</option>
                            </select>
                          </label>
                          <span className="catalogue-count" role="status">{visibleCourses.length} of {courses.length} courses</span>
                        </div>
                        {courseListLoading ? <p role="status">Loading course catalogue…</p> : !visibleCourses.length ? (
                          <div className="empty">
                            <h2>{courses.length ? 'No matching courses' : 'No courses found'}</h2>
                            <p>{courses.length ? 'Try another search or course type.' : 'The course catalogue is currently empty.'}</p>
                          </div>
                        ) : (
                          <div className="table-container">
                            <table className="management-table">
                              <thead>
                                <tr>
                                  <th scope="col">Course Code</th>
                                  <th scope="col">Name</th>
                                  <th scope="col">Credits</th>
                                  <th scope="col">Type</th>
                                  <th scope="col">Faculty / Major</th>
                                  <th scope="col">Recommended Semester</th>
                                  <th scope="col">Offering Season</th>
                                  <th scope="col">Actions</th>
                                </tr>
                              </thead>

                              <tbody>
                                {visibleCourses.map(course => (
                                  <tr key={course._id}>
                                    <td>
                                      <strong>{course.courseCode}</strong>
                                    </td>

                                    <td>{course.title}</td>

                                    <td>{course.credits}</td>

                                    <td>{course.courseType}</td>

                                    <td>
                                      {course.faculty || course.major || '—'}
                                    </td>

                                    <td>{course.recommendedSemester || '—'}</td>

                                    <td>{course.offeringSeason || '—'}</td>
                                    <td>
                                      <ActionButton
                                        className="table-action"
                                        onClick={() => {
                                          setCourseEditorOpen(true); setSelectedCourse(course);

                                          setCourseForm({
                                            courseCode: course.courseCode || '',
                                            title: course.title || '',
                                            credits: course.credits || '',
                                            courseType: course.courseType || 'Core',
                                            faculty: course.faculty || '',
                                            major: course.major || '',
                                            recommendedSemester: course.recommendedSemester || '',
                                            offeringSeason: course.offeringSeason || 'Winter',
                                            restrictedWith: course.restrictedWith || [],
                                            prerequisites: (course.prerequisites || [])
                                              .map(prerequisite =>
                                                typeof prerequisite === 'string'
                                                  ? prerequisite
                                                  : prerequisite.courseCode
                                              )
                                              .join(', ')
                                          });
                                        }}
                                        disabled={busy}
                                      >
                                        <Icon name="edit" size={14} /> Edit
                                      </ActionButton>


                                      <ActionButton
                                        className="table-action"
                                        onClick={() => deleteCourse(course)}
                                        disabled={busy}
                                      >
                                        <span aria-hidden="true">×</span> Delete
                                      </ActionButton>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </section>
                    ) :

                      <section className="student-management">
                        <div className="student-management-header">
                          <div>
                            <h2 className="student-management-title">Students Directory</h2>
                            <p className="muted student-management-subtitle">
                              Search, filter, and inspect scheduling workflow statuses for all GUC students
                            </p>
                          </div>
                          <div className="student-header-meta">
                            <span className="term-badge">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                              Current Term: {studentsTerm ? `${studentsTerm.season} ${studentsTerm.year} (${studentsTerm.termCode})` : 'None active'}
                            </span>
                            <span className="results-count-badge">
                              {students.length} {students.length === 1 ? 'student' : 'students'} shown
                            </span>
                          </div>
                        </div>

                        <div className="student-filter-card">
                          <div className="search-bar-row">
                            <div className="search-input-wrapper">
                              <svg className="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                              <input
                                id="student-search-input"
                                className="search-input-field"
                                type="search"
                                placeholder="Search by student ID (e.g. 64-10001), full name, or GUC email..."
                                value={filters.search}
                                onChange={e => setFilters({ ...filters, search: e.target.value })}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    setStudents([]);
                                    setStudentCursor(null);
                                    loadStudents();
                                  }
                                }}
                              />
                              {filters.search && (
                                <ActionButton
                                  type="button"
                                  className="clear-search-btn"
                                  title="Clear search"
                                  onClick={() => {
                                    const updated = { ...filters, search: '' };
                                    setFilters(updated);
                                    setStudents([]);
                                    setStudentCursor(null);
                                    loadStudents(null, updated);
                                  }}
                                >
                                  ×
                                </ActionButton>
                              )}
                            </div>
                            <ActionButton
                              type="button"
                              className="primary search-btn"
                              disabled={busy}
                              onClick={() => { setStudents([]); setStudentCursor(null); loadStudents(); }}
                            >
                              Search
                            </ActionButton>
                          </div>

                          <div className="filter-controls-header">
                            <div className="filter-header-left">
                              <span className="filter-header-title">
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
                                Filter students
                              </span>
                              {Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length > 0 && (
                                <span className="active-filter-badge">
                                  {Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length} active
                                </span>
                              )}
                            </div>
                            {(Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length > 0 || filters.search) && (
                              <ActionButton
                                type="button"
                                className="clear-all-filters-btn"
                                onClick={handleClearFilters}
                              >
                                Reset All Filters
                              </ActionButton>
                            )}
                          </div>

                          <div className="filters-grid">
                            <div className="filter-group">
                              <label htmlFor="filter-student-type">Student Type</label>
                              <select
                                id="filter-student-type"
                                value={filters.studentType}
                                onChange={e => setFilters({ ...filters, studentType: e.target.value })}
                              >
                                <option value="">All Student Types</option>
                                <option value="Normal">Normal Student</option>
                                <option value="Advising">Advising Student</option>
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-assigned-advisor">Assigned Advisor</label>
                              <select
                                id="filter-assigned-advisor"
                                value={filters.assignedAdvisor}
                                onChange={e => setFilters({ ...filters, assignedAdvisor: e.target.value })}
                              >
                                <option value="">All Advisors</option>
                                <option value="unassigned">Unassigned / None</option>
                                {(filterOptions.advisors.length ? filterOptions.advisors : advisors).map(a => (
                                  <option key={a.id} value={a.id}>{a.fullName}</option>
                                ))}
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-major">Major</label>
                              <select
                                id="filter-major"
                                value={filters.major}
                                onChange={e => setFilters({ ...filters, major: e.target.value })}
                              >
                                <option value="">All Majors</option>
                                {filterOptions.majors.map(m => (
                                  <option key={m} value={m}>{m}</option>
                                ))}
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-semester">Current Semester</label>
                              <select
                                id="filter-semester"
                                value={filters.semester}
                                onChange={e => setFilters({ ...filters, semester: e.target.value })}
                              >
                                <option value="">All Semesters</option>
                                {filterOptions.semesters.map(s => (
                                  <option key={s} value={String(s)}>Semester {s}</option>
                                ))}
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-standing">Academic Standing</label>
                              <select
                                id="filter-standing"
                                value={filters.standing}
                                onChange={e => setFilters({ ...filters, standing: e.target.value })}
                              >
                                <option value="">All Standings</option>
                                {filterOptions.standings.map(st => (
                                  <option key={st} value={st}>{st}</option>
                                ))}
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-workflow-status">Workflow Status</label>
                              <select
                                id="filter-workflow-status"
                                value={filters.workflowStatus}
                                onChange={e => setFilters({ ...filters, workflowStatus: e.target.value })}
                              >
                                <option value="">All Workflow Statuses</option>
                                <optgroup label="Normal Student Statuses">
                                  <option value="ScheduleAssigned">Schedule Assigned</option>
                                  <option value="SwapRequestOpen">Swap Request Open</option>
                                  <option value="SwapCompleted">Swap Completed</option>
                                  <option value="SwapWithdrawn">Swap Withdrawn</option>
                                  <option value="SwapExpired">Swap Expired</option>
                                </optgroup>
                                <optgroup label="Advising Student Statuses">
                                  <option value="Not Started">Not Started</option>
                                  <option value="Draft">Draft</option>
                                  <option value="ReadyForReview">Ready for Student Review</option>
                                  <option value="ChangeRequestPending">Change Request Pending</option>
                                  <option value="PendingApproval">Pending Approval</option>
                                  <option value="AwaitingPaymentChoice">Awaiting Payment Choice</option>
                                  <option value="Deferred">Deferred to Next Installment</option>
                                  <option value="ReadyToProcess">Ready to Process</option>
                                  <option value="Processed">Processed</option>
                                  <option value="Reopened">Reopened</option>
                                </optgroup>
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-blocking-step">Blocking Step</label>
                              <select
                                id="filter-blocking-step"
                                value={filters.blockingStep}
                                onChange={e => setFilters({ ...filters, blockingStep: e.target.value })}
                              >
                                <option value="">All Blocking Steps</option>
                                <option value="none">None (No blocking step)</option>
                                {filterOptions.blockingSteps.filter(b => b && b.toLowerCase() !== 'none').map(step => (
                                  <option key={step} value={step}>{step}</option>
                                ))}
                              </select>
                            </div>

                            <div className="filter-group">
                              <label htmlFor="filter-account-status">Account Status</label>
                              <select
                                id="filter-account-status"
                                value={filters.accountStatus}
                                onChange={e => setFilters({ ...filters, accountStatus: e.target.value })}
                              >
                                <option value="">All Account Statuses</option>
                                <option value="Active">Active</option>
                                <option value="Inactive">Inactive</option>
                              </select>
                            </div>
                          </div>

                          <div className="filter-footer-row">
                            <div className="active-tags-container">
                              {Object.entries(filters).map(([key, val]) => {
                                if (!val || key === 'search') return null;
                                return (
                                  <span key={key} className="active-tag-chip">
                                    <span className="tag-key">{filterFieldLabels[key] || key}:</span>
                                    <span className="tag-val">{formatFilterValue(key, val)}</span>
                                    <ActionButton
                                      type="button"
                                      className="tag-remove-btn"
                                      title={`Remove ${filterFieldLabels[key] || key} filter`}
                                      onClick={() => handleRemoveFilter(key)}
                                    >
                                      ×
                                    </ActionButton>
                                  </span>
                                );
                              })}
                            </div>
                            <div className="filter-action-buttons">
                              <ActionButton
                                type="button"
                                className="secondary reset-btn"
                                disabled={busy || (!Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length && !filters.search)}
                                onClick={handleClearFilters}
                              >
                                Reset
                              </ActionButton>
                              <ActionButton
                                type="button"
                                className="primary apply-btn"
                                disabled={busy}
                                onClick={() => { setStudents([]); setStudentCursor(null); loadStudents(); }}
                              >
                                Apply Filters
                              </ActionButton>
                            </div>
                          </div>
                        </div>

                        {selectedStudent && studentHistoryOpen && profile.role === 'Coordinator' && selectedStudent.student.studentType === 'Advising' ? (
                          // REQ 54: Coordinators may view any advising student's academic history.
                          <div className="detail-view">
                            <ActionButton className="text-button" onClick={() => setStudentHistoryOpen(false)}>← Back to student details</ActionButton>
                            <AcademicHistory key={selectedStudent.student._id} path={'/academic-history/students/' + selectedStudent.student._id} onError={handleError} showMandatoryCandidates />
                          </div>
                        ) : selectedStudent ? (
                          <div className="detail-view">
                            <ActionButton className="text-button" onClick={() => { setSelectedStudent(null); setNotice(''); setError(''); }}>← Back to list</ActionButton>
                            <section className="profile-card">
                              <div className="profile-heading">
                                <div className="avatar">{selectedStudent.user.fullName?.split(' ').map(part => part[0]).slice(0, 2).join('')}</div>
                                <div>
                                  <h2>{selectedStudent.user.fullName}</h2>
                                  <p className="muted">{selectedStudent.student.studentType} student</p>
                                  <span className={`status-badge ${selectedStudent.user.accountStatus === 'Active' ? 'badge-active' : 'badge-inactive'}`}>
                                    {selectedStudent.user.accountStatus}
                                  </span>
                                </div>
                              </div>
                              {selectedStudent.student.studentType === 'Advising' && <AdvisingSummary studentId={selectedStudent.student._id} />}
                              <dl className="details">
                                <div><dt>Student ID</dt><dd>{selectedStudent.student.studentId}</dd></div>
                                <div><dt>Current schedule</dt><dd><ActionButton type="button" className="secondary" onClick={() => {
                                  setScheduleStudentId(selectedStudent.student.studentId); setTab('weeklySchedule'); setError(''); setNotice('');
                                }}>View weekly schedule</ActionButton></dd></div>
                                {selectedStudent.student.studentType === 'Advising' && profile.role === 'Coordinator' && (
                                  <div>
                                    <dt>Draft schedule</dt>
                                    <dd>
                                      <ActionButton
                                        type="button"
                                        className="secondary"
                                        onClick={() => {
                                          setAdvisingDraftStudentId(selectedStudent.student._id);
                                          setTab('advisingDraft');
                                          setError('');
                                          setNotice('');
                                        }}
                                      >
                                        Edit draft schedule
                                      </ActionButton>
                                    </dd>
                                  </div>
                                )}
                                <div><dt>GUC Email</dt><dd>{selectedStudent.user.email}</dd></div>
                                <div><dt>Major</dt><dd>{selectedStudent.student.major}</dd></div>
                                <div><dt>Semester</dt><dd>{selectedStudent.student.currentSemester}</dd></div>
                                <div><dt>Standing</dt><dd>{selectedStudent.student.academicStanding}</dd></div>
                                <div><dt>Workflow Status</dt><dd>{displayStatus(selectedStudent.student.workflowStatus)}</dd></div>
                                <div><dt>Blocking Step</dt><dd>{selectedStudent.student.blockingStep || 'None'}</dd></div>
                                <div><dt>Account Status</dt><dd>{selectedStudent.user.accountStatus}</dd></div>
                                {selectedStudent.student.studentType === 'Advising' && <div><dt>Assigned advisor</dt><dd>{selectedStudent.student.assignedAdvisor
                                  ? <>{selectedStudent.student.assignedAdvisor.fullName}<br /><a href={'mailto:' + selectedStudent.student.assignedAdvisor.email}>{selectedStudent.student.assignedAdvisor.email}</a></>
                                  : 'Not assigned'}</dd></div>}
                                {profile.role === 'Coordinator' && selectedStudent.student.studentType === 'Advising' && <div><dt>Academic history</dt><dd>
                                  <ActionButton type="button" className="secondary" onClick={() => setStudentHistoryOpen(true)}>View academic history</ActionButton></dd></div>}
                              </dl>
                              {profile.role === 'Coordinator' && selectedStudent.student.studentType === 'Advising' && (
                                <form className="advisor-form" onSubmit={assignAdvisor}>
                                  <label htmlFor="assignment-advisor">{selectedStudent.student.assignedAdvisor ? 'Reassign advisor' : 'Assign advisor'}</label>
                                  <div className="advisor-input-row">
                                    <select id="assignment-advisor" required disabled={busy} value={assignmentAdvisorId} onChange={event => setAssignmentAdvisorId(event.target.value)}>
                                      <option value="">Choose an active advisor</option>
                                      {advisors.filter(advisor => advisor.accountStatus === 'Active').map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
                                    </select>
                                    <ActionButton className="primary" disabled={busy || !assignmentAdvisorId || assignmentAdvisorId === selectedStudent.student.assignedAdvisor?._id}>
                                      {busy ? 'Saving…' : 'Save advisor assignment'}
                                    </ActionButton>
                                  </div>
                                  {!advisors.some(advisor => advisor.accountStatus === 'Active') && <p className="field-hint">Add an active advisor from the Advisors tab first.</p>}
                                  <p className="field-hint">Reassignment preserves the student's schedule, requests, plans and advisor history.</p>
                                </form>
                              )}
                              {profile.role === 'Administrator' && (
                                <div className="status-action">
                                  <ActionButton
                                    id="toggle-account-status-btn"
                                    className={selectedStudent.user.accountStatus === 'Active' ? 'danger' : 'primary'}
                                    disabled={busy}
                                    onClick={() => toggleAccountStatus(selectedStudent.user.id, selectedStudent.user.accountStatus)}
                                  >
                                    {selectedStudent.user.accountStatus === 'Active' ? 'Deactivate account' : 'Activate account'}
                                  </ActionButton>
                                  <p className="field-hint">
                                    {selectedStudent.user.accountStatus === 'Active'
                                      ? 'Deactivating prevents login but preserves all academic, scheduling and audit history.'
                                      : 'Activating allows the user to log in again.'}
                                  </p>
                                </div>
                              )}
                            </section>
                            {selectedStudent.student.studentType === 'Advising' && canAccessPage(profile, 'scheduleActivity') &&
                              <ScheduleActivityHistory key={selectedStudent.student._id} studentId={selectedStudent.student._id} />}
                          </div>
                        ) : (
                          <div className="table-container student-directory">
                            <table className="student-table">
                              <thead>
                                <tr>
                                  <th scope="col">Student ID</th>
                                  <th scope="col">Full Name</th>
                                  <th scope="col">GUC Email</th>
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
                                    <td><span className="student-id-pill">{s.studentId}</span></td>
                                    <td><ActionButton type="button" className="student-link" disabled={busy} onClick={() => selectStudent(s._id)} aria-label={`Open details for ${s.user.fullName} (${s.studentId})`}>{s.user.fullName}</ActionButton></td>
                                    <td><a className="email-link" href={'mailto:' + s.user.email}>{s.user.email}</a></td>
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
                            {!students.length && !busy && (
                              <div className="empty">
                                <h2>No students found</h2>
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
                          </div>
                        )}
                      </section>}
        </Suspense>
      </section>
    </main>}
  </div>;
}
export default App;
