import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import CourseOfferingCreate from './CourseOfferingCreate';
import CourseOfferingsView from './CourseOfferingsView';
import ScheduleTemplatesView from './ScheduleTemplatesView';
import WeeklySchedule from './WeeklySchedule';
import WalletView from './WalletView';
import AdvisingStudentsView from './AdvisingStudentsView';
import AcademicHistory from './AcademicHistory';
import SchedulingPreferences from './SchedulingPreferences';
import AdvisingDraftSchedule from './AdvisingDraftSchedule';
import './App.css';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('profile');
  const [scheduleStudentId, setScheduleStudentId] = useState('');
  const [advisingDraftStudentId, setAdvisingDraftStudentId] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [unread, setUnread] = useState(0);

  // Academic Terms State (REQ 16, 17)
  const [academicTerms, setAcademicTerms] = useState([]);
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
    prerequisites: ''
  });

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
        if (data.role === 'Coordinator' || data.role === 'Administrator') {
          loadAdvisors();
          loadAcademicTerms();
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
      setNotifications([]);
      setMode('login');
      setPassword('');
    }
    setError(err.message);
  }, []);

  async function loadNotifications(cursor) {
    const data = await api('/notifications' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
    setNotifications(current => cursor ? [...current, ...data.notifications] : data.notifications);
    setNextCursor(data.nextCursor);
    setUnread(data.unreadCount);
  }

  async function login(event) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email, password } });
      setProfile(data.user); setPassword(''); setTab('profile');
      const details = await api('/me');
      setProfile(details.profile);
      await loadNotifications();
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
      setProfile(null); setNotifications([]); setUnread(0); setPassword('');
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
      setNotifications(current => current.map(item => item._id === id ? data.notification : item));
      setUnread(current => Math.max(0, current - 1));
    } catch (err) { handleError(err); } finally { setBusy(false); }
  }

  const loadAcademicTerms = async () => {
    try {
      const data = await api('/academic-terms');
      setAcademicTerms(data.terms || []);
    } catch (error) {
      handleError(error);
    }
  };

  async function loadCourses() {
    try {
      const data = await api('/courses');
      setCourses(data.courses || []);
    } catch (err) {
      handleError(err);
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
        prerequisites: ''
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

      setNotice(data.message || 'Course updated successfully.');
      setSelectedCourse(null);

      setCourseForm({
        courseCode: '',
        title: '',
        credits: '',
        courseType: 'Core',
        faculty: '',
        major: '',
        recommendedSemester: '',
        offeringSeason: 'Winter',
        prerequisites: ''
      });

      await loadCourses();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function deleteCourse(course) {
    const confirmed = window.confirm(
      `Are you sure you want to delete ${course.courseCode}?`
    );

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
        prerequisites: ''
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

      setNotice(data.message || 'Academic term updated successfully.');
      setSelectedAcademicTerm(null);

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
    if (!window.confirm(`Are you sure you want to ${next === 'Inactive' ? 'deactivate' : 'activate'} this account?`)) return;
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
    if (!window.confirm(`Are you sure you want to remove ${nameToRemove} from the advising system? This will revoke their access, but will NOT delete their past schedule activity history.`)) {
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
    setMode(value); setError(''); setNotice(''); setPassword(''); setConfirm(''); setCode('');
  }

  if (loading) return <main className="loading" role="status">Opening your account…</main>;

  return <div className={profile ? 'portal' : 'portal auth-portal'}>
    <header className="topbar"><a className="brand" href="/"><span className="brand-mark">GUC</span><span>Student & advising portal</span></a>
      {profile && <button className="secondary" disabled={busy} onClick={logout}>Log out</button>}
    </header>
    {!profile ? <main className="auth-layout">
      <section className="welcome"><p className="eyebrow">YOUR UNIVERSITY ACCOUNT</p><h1>A clear view of<br />what comes next.</h1>
        <p>Access your profile and keep up with updates from your university.</p>
        <div className="welcome-note"><span>01 — 05</span><p>One account for students, advisors,<br />coordinators and administrators.</p></div>
      </section>
      <section className="auth-card" aria-labelledby="auth-title">
        <p className="eyebrow">WELCOME TO GUC</p>
        <h2 id="auth-title">{mode === 'login' ? 'Log in to your account' : mode === 'forgot' ? 'Reset your password' : 'Enter your reset code'}</h2>
        <p className="muted">{mode === 'login' ? 'Use the GUC credentials provided by your university.' : mode === 'forgot' ? 'We will send a one-time code to your GUC email.' : 'The code expires after 10 minutes. Choose a new password below.'}</p>
        {error && <p className="alert error" role="alert">{error}</p>}
        {notice && <p className="alert success" role="status">{notice}</p>}
        <form onSubmit={mode === 'login' ? login : mode === 'forgot' ? requestCode : resetPassword}>
          <label htmlFor="email">GUC email</label>
          <input id="email" name="email" type="email" autoComplete="username" maxLength={254} required value={email} disabled={busy} onChange={e => setEmail(e.target.value)} placeholder="name@student.guc.edu.eg" />
          {mode === 'reset' && <><label htmlFor="code">One-time code</label><input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={e => setCode(e.target.value)} placeholder="6-digit code" /></>}
          {mode !== 'forgot' && <><label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</label><input id="password" name="password" type="password" autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} minLength={mode === 'reset' ? 12 : 1} maxLength={128} required value={password} disabled={busy} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" /></>}
          {mode === 'reset' && <><p className="field-hint">Use 12–128 characters.</p><label htmlFor="confirm">Confirm new password</label><input id="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required disabled={busy} value={confirm} onChange={e => setConfirm(e.target.value)} /></>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset code' : 'Save new password'}</button>
        </form>
        <button className="text-button" disabled={busy} onClick={() => switchMode(mode === 'login' ? 'forgot' : 'login')}>{mode === 'login' ? 'Forgot your password?' : 'Back to login'}</button>
        {mode === 'reset' && <button className="text-button" disabled={busy} onClick={requestCode}>Resend code</button>}
        <p className="account-note">Accounts are provided by the university. Only active accounts can log in.</p>
      </section>
    </main> : <main className="account-layout">
      <aside>
        <p className="eyebrow">MY ACCOUNT</p>
        <button className={tab === 'profile' ? 'nav active' : 'nav'} onClick={() => { setTab('profile'); setError(''); }}>My profile</button>
        <button className={tab === 'weeklySchedule' ? 'nav active' : 'nav'} onClick={() => {
          setScheduleStudentId(''); setTab('weeklySchedule'); setError(''); setNotice('');
        }}>{profile.role === 'Student' ? 'My weekly schedule' : 'Weekly schedules'}</button>
        {profile.role === 'Student' && profile.student?.studentType === 'Advising' &&
          <button className={tab === 'wallet' ? 'nav active' : 'nav'} onClick={() => { setTab('wallet'); setError(''); setNotice(''); }}>My wallet</button>}
        {profile.role === 'Student' && profile.student?.studentType === 'Advising' &&
          <button className={tab === 'academicHistory' ? 'nav active' : 'nav'} onClick={() => { setTab('academicHistory'); setError(''); setNotice(''); }}>My academic history</button>}
        {profile.role === 'Student' && profile.student?.studentType === 'Advising' &&
          <button className={tab === 'schedulingPreferences' ? 'nav active' : 'nav'} onClick={() => { setTab('schedulingPreferences'); setError(''); setNotice(''); }}
  >
    Scheduling Preferences
  </button>}
        {profile.role === 'Advisor' &&
          <button className={tab === 'advisingStudents' ? 'nav active' : 'nav'} onClick={() => { setTab('advisingStudents'); setError(''); setNotice(''); }}>Advising students</button>}
        <button className={tab === 'notifications' ? 'nav active' : 'nav'} disabled={busy} onClick={() => { setTab('notifications'); refreshNotifications(); }}>Notifications {unread > 0 && <span className="badge">{unread}</span>}</button>
        {(profile.role === 'Coordinator' || profile.role === 'Administrator') && (
          <>
            <button
              className={tab === 'academicTerms' ? 'nav active' : 'nav'}
              disabled={busy}
              onClick={() => {
                setTab('academicTerms');
                setError('');
                setNotice('');
                loadAcademicTerms();
              }}
            >
              Academic Terms
            </button>

            <button
              className={['courses', 'createOffering', 'offerings'].includes(tab) ? 'nav active' : 'nav'}
              disabled={busy}
              onClick={() => {
                setTab('courses');
                setError('');
                setNotice('');
                loadCourses();
              }}
            >
              Course Catalogue
            </button>

            <button className={tab === 'advisors' ? 'nav active' : 'nav'} disabled={busy} onClick={() => { setTab('advisors'); setError(''); setNotice(''); loadAdvisors(); }}>Advisors</button>

            <button className={tab === 'students' ? 'nav active' : 'nav'} disabled={busy} onClick={() => { setTab('students'); setError(''); setNotice(''); setSelectedStudent(null); loadStudentFilterOptions(); setStudents([]); setStudentCursor(null); loadStudents(); }}>Students</button>

            {profile.role === 'Coordinator' && (
              <button
                className={tab === 'standardSchedules' ? 'nav active' : 'nav'}
                disabled={busy}
                onClick={() => {
                  setTab('standardSchedules');
                  setError('');
                  setNotice('');
                }}
              >
                Standard Schedules
              </button>
            )}
          </>
        )}
      </aside>
      <section className="account-content">
        <p className="eyebrow">{profile.role}</p>
        <h1 style={{ marginBottom: '1rem' }}>{tab === 'advisingDraft' ? 'Advising Draft Schedule' : tab === 'weeklySchedule' ? 'Weekly schedule' : tab === 'academicHistory' ? 'My academic history' : tab === 'schedulingPreferences' ? 'Scheduling Preferences' : tab === 'advisingStudents' ? 'Advising students' : tab === 'weeklySchedule' ? 'Weekly schedule' : tab === 'profile' ? 'My profile' : tab === 'notifications' ? 'Notifications' : tab === 'academicTerms' ? 'Academic Terms' : tab === 'courses' ? 'Course Catalogue' : tab === 'createOffering' ? 'Create course offering' : tab === 'offerings' ? 'Course offerings' : tab === 'standardSchedules' ? 'Standard Schedules' : tab === 'advisors' ? 'Advisor Management' : 'Student Management'}</h1>
        <p className="muted">{tab === 'advisingDraft' ? 'Create and update the current advising student draft schedule while respecting academic and scheduling rules.' :tab === 'wallet' ? 'Your wallet balance, refund credits and payment debits.' : tab === 'academicHistory' ? 'Your completed courses with grades, current courses and remaining courses.' : tab === 'schedulingPreferences' ? 'Set your preferred days, times, groups and days off before the advising deadline.' : tab === 'advisingStudents' ? 'Every advising student with their assigned advisor, workflow status, blocking step and last update time.' : tab === 'weeklySchedule' ? 'Current term lecture, tutorial and lab meetings, including days off.' : tab === 'profile' ? 'Your university account and academic information.' : tab === 'notifications' ? 'Updates for your account, all in one place.' : tab === 'academicTerms' ? 'Create and update academic terms and their important registration and advising deadlines.' : tab === 'courses' ? 'Create, view, update and delete courses in the university catalogue.' : tab === 'createOffering' ? 'Set up instructors, eligible student groups and weekly lecture, tutorial and lab meetings.' : tab === 'offerings' ? 'Choose an academic term and inspect its course offerings, instructors and weekly slots.' : tab === 'standardSchedules' ? 'Create and update standard schedule templates and assign normal students to study groups.' : tab === 'advisors' ? 'Add advisors to the advising system and view active advisors.' : 'Search and manage students across the university.'}</p>
        {notice && <p className="alert success" role="status">{notice}</p>}
        {error && <p className="alert error" role="alert">{error}</p>}

        {tab === 'wallet' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <WalletView key={profile.id} onError={handleError} /> : tab === 'academicHistory' && profile.role === 'Student' && profile.student?.studentType === 'Advising' ? <AcademicHistory key={profile.id} path="/academic-history/me" onError={handleError} /> : tab === 'schedulingPreferences' && profile.role === 'Student' && profile.student?.studentType === 'Advising'? <SchedulingPreferences key={profile.id} onError={handleError} /> : tab === 'advisingStudents' && profile.role === 'Advisor' ? <AdvisingStudentsView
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
/>  : tab === 'advisingDraft' && ['Advisor', 'Coordinator'].includes(profile.role) ? ( <AdvisingDraftSchedule key={`${profile.id}-${advisingDraftStudentId}`} studentId={advisingDraftStudentId} onError={handleError} onBack={() => { setTab(profile.role === 'Advisor' ? 'advisingStudents' : 'students'); setError(''); setNotice(''); }}  />
) : tab === 'weeklySchedule' ? <WeeklySchedule key={`${profile.id}-${scheduleStudentId}`} 
role={profile.role} studentId={scheduleStudentId} onError={handleError} /> : ['createOffering', 'offerings'].includes(tab) ? <>
          <button type="button" className="secondary" onClick={() => { setTab('courses'); setError(''); setNotice(''); loadCourses(); }}>Back to Course Catalogue</button>
          {tab === 'createOffering' ? <CourseOfferingCreate onError={handleError} /> : <CourseOfferingsView onError={handleError} />}
        </> : tab === 'standardSchedules' ? <ScheduleTemplatesView onError={handleError} /> : tab === 'profile' ? <section className="profile-card">
          <div className="profile-heading"><div className="avatar">{profile.fullName?.split(' ').map(part => part[0]).slice(0, 2).join('')}</div><div><h2>{profile.fullName}</h2><p className="muted">{profile.student ? profile.student.studentType + ' student' : profile.role}</p></div></div>
          <dl className="details"><div><dt>Full name</dt><dd>{profile.fullName}</dd></div><div><dt>GUC email</dt><dd>{profile.email}</dd></div><div><dt>Role</dt><dd>{profile.role}</dd></div>
            {profile.student && <><div><dt>Student ID</dt><dd>{profile.student.studentId}</dd></div><div><dt>Student type</dt><dd>{profile.student.studentType}</dd></div><div><dt>Major</dt><dd>{profile.student.major}</dd></div><div><dt>Current semester</dt><dd>{profile.student.currentSemester}</dd></div><div><dt>Academic standing</dt><dd>{profile.student.academicStanding}</dd></div><div><dt>Assigned advisor</dt><dd>{profile.student.assignedAdvisor ? <>{profile.student.assignedAdvisor.fullName}<br /><a href={'mailto:' + profile.student.assignedAdvisor.email}>{profile.student.assignedAdvisor.email}</a></> : 'Not assigned'}</dd></div><div><dt>Schedule status</dt><dd>{displayStatus(profile.student.scheduleStatus)}</dd></div></>}
          </dl></section> :
          tab === 'notifications' ? <section className="notification-section" aria-busy={busy}>
            <div className="list-heading"><span>{unread} unread</span><button className="secondary" disabled={busy} onClick={() => refreshNotifications()}>Refresh</button></div>
            {!notifications.length && <div className="empty"><h2>{busy ? 'Loading updates…' : 'You are all caught up'}</h2><p>Your in-app notifications will appear here.</p></div>}
            <ul className="notification-list">{notifications.map(item => <li key={item._id} className={item.isRead ? '' : 'unread'}><div><div className="notification-title"><h2>{item.title || 'University update'}</h2><span>{item.isRead ? 'Read' : 'Unread'}</span></div><p>{item.message}</p><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></div>{!item.isRead && <button className="secondary" disabled={busy} onClick={() => markRead(item._id)}>Mark as read</button>}</li>)}</ul>
            {nextCursor && <button className="secondary" disabled={busy} onClick={() => refreshNotifications(nextCursor)}>Load older notifications</button>}
          </section> :
            tab === 'advisors' ? <section className="advisor-management">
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
                    <button
                      type="submit"
                      className="primary"
                      disabled={busy || !lookupUser || (lookupUser.role === 'Advisor' && lookupUser.inAdvisingSystem)}
                    >
                      {busy ? 'Adding…' : 'Add to Advising System'}
                    </button>
                  </div>

                  {lookupBusy && <p className="field-hint">Looking up staff member…</p>}
                  {lookupError && <p className="field-hint" style={{ color: '#ef4444' }}>{lookupError}</p>}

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
                          <button
                            type="button"
                            className="danger"
                            disabled={busy}
                            onClick={() => handleRemoveAdvisor(lookupUser.email, lookupUser.fullName)}
                          >
                            Remove from Advising System
                          </button>
                          <span className="field-hint" style={{ margin: 0 }}>Past schedule activity history will be retained.</span>
                        </div>
                      ) : (
                        <p className="field-hint" style={{ color: '#059669', marginTop: '0.5rem', fontWeight: 600 }}>
                          Click "Add to Advising System" to create this account with a generated password and notify them via email.
                        </p>
                      )}
                    </div>
                  )}
                </form>

                {createdCredentials && (
                  <div className="advisor-preview-box" style={{ background: '#ecfdf5', borderColor: '#a7f3d0', marginTop: '16px' }}>
                    <div className="preview-header">
                      <span className="preview-label" style={{ color: '#065f46' }}>✅ Advisor Account Created & Added</span>
                      <button className="text-button" onClick={() => setCreatedCredentials(null)}>Dismiss</button>
                    </div>
                    <p style={{ margin: '4px 0 10px', fontSize: '13px', color: '#047857' }}>
                      The advisor account has been saved in MongoDB and an email has been sent. Credentials were also printed to the server terminal.
                    </p>
                    <div className="preview-name">
                      <strong>Full Name:</strong> <span>{createdCredentials.fullName}</span>
                    </div>
                    <div className="preview-meta" style={{ flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
                      <span><strong>Login Email:</strong> <code>{createdCredentials.email}</code></span>
                      <span><strong>Generated Password:</strong> <code style={{ background: '#d1fae5', padding: '2px 8px', borderRadius: '4px', fontWeight: 'bold' }}>{createdCredentials.password}</code></span>
                    </div>
                  </div>
                )}
              </div>

              <div className="advisors-list-section">
                <div className="list-heading">
                  <h2>Active Advisors in Advising System ({advisors.length})</h2>
                  <button className="secondary" disabled={busy} onClick={loadAdvisors}>Refresh List</button>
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
                          <th>Full Name</th>
                          <th>GUC Email</th>
                          <th>Advising Status</th>
                          <th>Account</th>
                          <th>Action</th>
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
                              <button
                                className="secondary danger"
                                style={{ padding: '6px 14px', fontSize: '12px' }}
                                disabled={busy}
                                onClick={() => handleRemoveAdvisor(adv.email, adv.fullName)}
                              >
                                Remove
                              </button>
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
                  <div className="list-heading">
                    <form
                      onSubmit={selectedAcademicTerm ? updateAcademicTerm : createAcademicTerm}
                      className="advisor-form"
                    >
                      <h2>Create Academic Term</h2>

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

                      <button className="primary" type="submit" disabled={busy}>
                        {busy
                          ? selectedAcademicTerm ? 'Updating…' : 'Creating…'
                          : selectedAcademicTerm ? 'Update Academic Term' : 'Create Academic Term'}
                      </button>
                      {selectedAcademicTerm && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => {
                            setSelectedAcademicTerm(null);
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
                          Cancel Edit
                        </button>
                      )}
                    </form>
                    <div>
                      <h2>Academic Terms</h2>
                      <p className="muted">
                        Manage academic terms and their important dates.
                      </p>
                    </div>

                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={loadAcademicTerms}
                    >
                      Refresh
                    </button>
                  </div>

                  {!academicTerms.length ? (
                    <div className="empty">
                      <h2>No academic terms found</h2>
                      <p>Create an academic term to get started.</p>
                    </div>
                  ) : (
                    <div className="table-container">
                      <table className="management-table">
                        <thead>
                          <tr>
                            <th>Term</th>
                            <th>Season</th>
                            <th>Term Start</th>
                            <th>Term End</th>
                            <th>Teaching Period</th>
                            <th>Advising Deadline</th>
                            <th>Swap Deadline</th>
                            <th>Action</th>
                          </tr>
                        </thead>

                        <tbody>
                          {academicTerms.map(term => (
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
                                <button
                                  className="secondary"
                                  disabled={busy}
                                  onClick={() => {
                                    setSelectedAcademicTerm(term);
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
                                  Edit
                                </button>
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
                        {profile.role === 'Administrator' && <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => { setTab('offerings'); setError(''); setNotice(''); }}
                        >
                          View course offerings
                        </button>}
                        {profile.role === 'Administrator' && <button
                          type="button"
                          className="primary"
                          disabled={busy}
                          onClick={() => { setTab('createOffering'); setError(''); setNotice(''); }}
                        >
                          Create course offering
                        </button>}
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={loadCourses}
                        >
                          Refresh
                        </button>
                      </div>
                    </div>

                    <form
                      onSubmit={selectedCourse ? updateCourse : createCourse}
                      className="advisor-form"
                    >
                      <h2>{selectedCourse ? 'Edit Course' : 'Create Course'}</h2>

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
                          <label htmlFor="course-faculty">Faculty</label>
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
                          <label htmlFor="course-major">Major</label>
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

                      <button className="primary" type="submit" disabled={busy}>
                        {busy
                          ? selectedCourse
                            ? 'Updating…'
                            : 'Creating…'
                          : selectedCourse
                            ? 'Update Course'
                            : 'Create Course'}
                      </button>
                    </form>

                    <div className="advisor-form">
                      <h2>Import Courses from CSV</h2>

                      <input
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

                      <button
                        className="primary"
                        type="button"
                        disabled={busy || !csvFile}
                        onClick={validateCourseCsv}
                      >
                        {busy ? 'Validating…' : 'Validate CSV'}
                      </button>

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
                        <button
                          className="primary"
                          type="button"
                          disabled={busy}
                          onClick={importCoursesCsv}
                        >
                          {busy ? 'Importing…' : 'Import Courses'}
                        </button>
                      )}
                    </div>

                    {!courses.length ? (
                      <div className="empty">
                        <h2>No courses found</h2>
                        <p>The course catalogue is currently empty.</p>
                      </div>
                    ) : (
                      <div className="table-container">
                        <table className="management-table">
                          <thead>
                            <tr>
                              <th>Course Code</th>
                              <th>Name</th>
                              <th>Credits</th>
                              <th>Type</th>
                              <th>Faculty / Major</th>
                              <th>Recommended Semester</th>
                              <th>Offering Season</th>
                              <th>Actions</th>
                            </tr>
                          </thead>

                          <tbody>
                            {courses.map(course => (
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
                                  <button
                                    className="table-action"
                                    onClick={() => {
                                      setSelectedCourse(course);

                                      setCourseForm({
                                        courseCode: course.courseCode || '',
                                        title: course.title || '',
                                        credits: course.credits || '',
                                        courseType: course.courseType || 'Core',
                                        faculty: course.faculty || '',
                                        major: course.major || '',
                                        recommendedSemester: course.recommendedSemester || '',
                                        offeringSeason: course.offeringSeason || 'Winter',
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
                                    Edit
                                  </button>


                                  <button
                                    className="table-action"
                                    onClick={() => deleteCourse(course)}
                                    disabled={busy}
                                  >
                                    Delete
                                  </button>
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
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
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
                          <svg className="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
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
                            <button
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
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          className="primary search-btn"
                          disabled={busy}
                          onClick={() => { setStudents([]); setStudentCursor(null); loadStudents(); }}
                        >
                          Search
                        </button>
                      </div>

                      <div className="filter-controls-header">
                        <div className="filter-header-left">
                          <span className="filter-header-title">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                            Filter Choices (Requirement 8)
                          </span>
                          {Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length > 0 && (
                            <span className="active-filter-badge">
                              {Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length} active
                            </span>
                          )}
                        </div>
                        {(Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length > 0 || filters.search) && (
                          <button
                            type="button"
                            className="clear-all-filters-btn"
                            onClick={handleClearFilters}
                          >
                            Reset All Filters
                          </button>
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
                                <button
                                  type="button"
                                  className="tag-remove-btn"
                                  title={`Remove ${filterFieldLabels[key] || key} filter`}
                                  onClick={() => handleRemoveFilter(key)}
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                        </div>
                        <div className="filter-action-buttons">
                          <button
                            type="button"
                            className="secondary reset-btn"
                            disabled={busy || (!Object.entries(filters).filter(([k, v]) => k !== 'search' && Boolean(v)).length && !filters.search)}
                            onClick={handleClearFilters}
                          >
                            Reset
                          </button>
                          <button
                            type="button"
                            className="primary apply-btn"
                            disabled={busy}
                            onClick={() => { setStudents([]); setStudentCursor(null); loadStudents(); }}
                          >
                            Apply Filters
                          </button>
                        </div>
                      </div>
                    </div>

                    {selectedStudent && studentHistoryOpen && profile.role === 'Coordinator' && selectedStudent.student.studentType === 'Advising' ? (
                      // REQ 54: Coordinators may view any advising student's academic history.
                      <div className="detail-view">
                        <button className="text-button" onClick={() => setStudentHistoryOpen(false)}>← Back to student details</button>
                        <AcademicHistory key={selectedStudent.student._id} path={'/academic-history/students/' + selectedStudent.student._id} onError={handleError} showMandatoryCandidates />
                      </div>
                    ) : selectedStudent ? (
                      <div className="detail-view">
                        <button className="text-button" onClick={() => { setSelectedStudent(null); setNotice(''); setError(''); }}>← Back to list</button>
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
                          <dl className="details">
                            <div><dt>Student ID</dt><dd>{selectedStudent.student.studentId}</dd></div>
                            <div><dt>Current schedule</dt><dd><button type="button" className="secondary" onClick={() => {
                              setScheduleStudentId(selectedStudent.student.studentId); setTab('weeklySchedule'); setError(''); setNotice('');
                            }}>View weekly schedule</button></dd></div>
                            {selectedStudent.student.studentType === 'Advising' && (
  <div>
    <dt>Draft schedule</dt>
    <dd>
      <button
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
      </button>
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
                              <button type="button" className="secondary" onClick={() => setStudentHistoryOpen(true)}>View academic history</button></dd></div>}
                          </dl>
                          {profile.role === 'Coordinator' && selectedStudent.student.studentType === 'Advising' && (
                            <form className="advisor-form" onSubmit={assignAdvisor}>
                              <label htmlFor="assignment-advisor">{selectedStudent.student.assignedAdvisor ? 'Reassign advisor' : 'Assign advisor'}</label>
                              <div className="advisor-input-row">
                                <select id="assignment-advisor" required disabled={busy} value={assignmentAdvisorId} onChange={event => setAssignmentAdvisorId(event.target.value)}>
                                  <option value="">Choose an active advisor</option>
                                  {advisors.filter(advisor => advisor.accountStatus === 'Active').map(advisor => <option key={advisor.id} value={advisor.id}>{advisor.fullName} — {advisor.email}</option>)}
                                </select>
                                <button className="primary" disabled={busy || !assignmentAdvisorId || assignmentAdvisorId === selectedStudent.student.assignedAdvisor?._id}>
                                  {busy ? 'Saving…' : 'Save advisor assignment'}
                                </button>
                              </div>
                              {!advisors.some(advisor => advisor.accountStatus === 'Active') && <p className="field-hint">Add an active advisor from the Advisors tab first.</p>}
                              <p className="field-hint">Reassignment preserves the student's schedule, requests, plans and advisor history.</p>
                            </form>
                          )}
                          {profile.role === 'Administrator' && (
                            <div className="status-action">
                              <button
                                id="toggle-account-status-btn"
                                className={selectedStudent.user.accountStatus === 'Active' ? 'danger' : 'primary'}
                                disabled={busy}
                                onClick={() => toggleAccountStatus(selectedStudent.user.id, selectedStudent.user.accountStatus)}
                              >
                                {selectedStudent.user.accountStatus === 'Active' ? 'Deactivate account' : 'Activate account'}
                              </button>
                              <p className="field-hint">
                                {selectedStudent.user.accountStatus === 'Active'
                                  ? 'Deactivating prevents login but preserves all academic, scheduling and audit history.'
                                  : 'Activating allows the user to log in again.'}
                              </p>
                            </div>
                          )}
                        </section>
                      </div>
                    ) : (
                      <div className="table-container student-directory">
                        <table className="student-table">
                          <thead>
                            <tr>
                              <th>Student ID</th>
                              <th>Full Name</th>
                              <th>GUC Email</th>
                              <th>Type</th>
                              <th>Major</th>
                              <th>Semester</th>
                              <th>Standing</th>
                              <th>Assigned Advisor</th>
                              <th>Workflow Status</th>
                              <th>Blocking Step</th>
                              <th>Last Update</th>
                              <th>Account</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {students.map(s => (
                              <tr key={s._id}>
                                <td><span className="student-id-pill">{s.studentId}</span></td>
                                <td><strong>{s.user.fullName}</strong></td>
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
                                <td>
                                  <button className="table-action-view" disabled={busy} onClick={() => selectStudent(s._id)}>
                                    View Details →
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {!students.length && !busy && (
                          <div className="empty">
                            <h2>No students found</h2>
                            <p>No students match your search query or selected filter criteria.</p>
                            <button type="button" className="secondary empty-reset-btn" onClick={handleClearFilters}>
                              Reset Filters & Search
                            </button>
                          </div>
                        )}
                        {studentCursor && (
                          <div className="load-more-container">
                            <button className="secondary" disabled={busy} onClick={() => loadStudents(studentCursor)}>
                              Load More Students
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </section>}
      </section>
    </main>}
    <footer>German University in Cairo <span>Student & advising portal</span></footer>
  </div>;
}
export default App;
