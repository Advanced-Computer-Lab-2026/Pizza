import LoadingIndicator from './ui/LoadingIndicator';
import ActionButton from './ui/ActionButton';
import Icon from './ui/Icon';
import { useEffect, useState } from 'react';
import './ScheduleTemplatesView.css';
import { api } from './api';
import { scheduleConflicts } from './scheduleConflicts';
import { askToConfirm, showToast } from './ui/feedback';
import WeeklyCalendar from './WeeklyCalendar';
import { schedulePreview } from './schedulePreview';
import ScheduleQualityAssessment from './ScheduleQualityAssessment';

const components = ['Lecture', 'Tutorial', 'Lab'];
const templateSteps = ['Schedule details', 'Courses and slots', 'Review'];

const meetingsFor = slot => slot.meetings?.length ? slot.meetings : [slot];

const termLabel = term =>
  term ? `${term.year} ${term.season} (${term.termCode})` : 'Term unavailable';

function meetingLabel(meeting) {
  return `${meeting.day} ${meeting.startTime}–${meeting.endTime}${meeting.room ? ` — Room ${meeting.room}` : ''}`;
}

function emptyCourse() {
  return {
    course: '',
    offering: '',
    lectureSlotId: '',
    tutorialSlotId: '',
    labSlotId: ''
  };
}

export default function ScheduleTemplatesView({ onError }) {
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState('');
  const [offerings, setOfferings] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [students, setStudents] = useState([]);

  const [major, setMajor] = useState('CS');
  const [semester, setSemester] = useState(3);
  const [groupNumber, setGroupNumber] = useState(1);
  const [courses, setCourses] = useState([emptyCourse()]);

  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [selectedStudent, setSelectedStudent] = useState('');
  const [assignGroup, setAssignGroup] = useState(1);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadedTerm, setLoadedTerm] = useState('');
  const [reload, setReload] = useState(0);
  const [step, setStep] = useState(0);
  const termLoading = Boolean(termId) && loadedTerm !== termId;
  const detailsReason = !major.trim() || !Number.isInteger(Number(semester)) || Number(semester) < 1 || !Number.isInteger(Number(groupNumber)) || Number(groupNumber) < 1 ? 'Enter a major, positive semester and study group.' : '';
  const coursesReason = !courses.length ? 'Add at least one course.'
      : courses.some(course => !offerings.some(offering => offering._id === course.offering)) ? 'Choose an available published offering for every course.'
        : courses.some(course => ![course.lectureSlotId, course.tutorialSlotId, course.labSlotId].some(Boolean)) ? 'Choose at least one meeting group for every course.'
          : new Set(courses.map(course => course.offering)).size !== courses.length ? 'Each course may appear only once.' : '';
  const invalidReason = detailsReason || coursesReason;
  const stepReason = step === 0 ? detailsReason : step === 1 ? coursesReason : invalidReason;
  const clashes = scheduleConflicts(courses, offerings);
  const normalizeMajor = value => ({ 'computer science': 'cs', csen: 'cs' }[String(value).trim().toLowerCase()] || String(value).trim().toLowerCase());
  const assignmentStudent = students.find(student => student._id === selectedStudent);
  const assignmentTemplate = assignmentStudent && templates.find(template => template.status === 'Published' && Number(template.groupNumber) === Number(assignGroup) && Number(template.semester) === Number(assignmentStudent.currentSemester) && normalizeMajor(template.major) === normalizeMajor(assignmentStudent.major));
  const assignmentClashes = assignmentTemplate ? scheduleConflicts(assignmentTemplate.courses, offerings) : [];
  const assignmentReason = !selectedStudent ? 'Choose a student before assigning a schedule.' : !Number.isInteger(Number(assignGroup)) || Number(assignGroup) < 1 ? 'Enter a positive study group number.' : !assignmentTemplate ? 'No published template matches this student’s major, semester and group.' : assignmentClashes.length ? 'Resolve the template’s timetable conflicts before assigning it.' : '';

  function goToStep(nextStep) {
    setStep(nextStep);
  }

  function submitStep(event) {
    event.preventDefault();
    if (busy || termLoading || stepReason || (step > 0 && clashes.length)) return;
    if (step < templateSteps.length - 1) {
      goToStep(step + 1);
      return;
    }
    return selectedTemplate ? updateTemplate(event) : saveTemplate(event);
  }

  useEffect(() => {
    let active = true;
    api('/schedule-templates/terms')
      .then(data => { if (active) setTerms(data.terms || []); })
      .catch(err => {
        if (!active) return;
        setError(err.message);
        if (err.status === 401) onError(err);
      });
    return () => { active = false; };
  }, [onError, reload]);

  useEffect(() => {
    if (!termId) return;
    let active = true;

    Promise.all([
      api('/schedule-templates/published-offerings?term=' + encodeURIComponent(termId)),
      api('/schedule-templates?term=' + encodeURIComponent(termId)),
      api('/students?studentType=Normal')
    ])
      .then(([offeringData, templateData, studentData]) => {
        if (!active) return;
        setOfferings((offeringData.offerings || []).filter(item => item.isPublished));
        setTemplates(templateData.templates || []);
        setStudents(studentData.students || []);
        setLoadedTerm(termId);
        setError('');
      })
      .catch(err => {
        if (!active) return;
        setError(err.message);
        setLoadedTerm(termId);
        if (err.status === 401) onError(err);
      });
    return () => { active = false; };
  }, [termId, onError, reload]);

  function updateCourse(index, field, value) {
    setCourses(current => current.map((course, i) =>
      i === index ? { ...course, [field]: value } : course
    ));
  }

  function chooseOffering(index, offeringId) {
    const offering = offerings.find(item => item._id === offeringId);

    setCourses(current => current.map((course, i) =>
      i === index
        ? {
            ...course,
            offering: offeringId,
            course: offering?.course?._id || '',
            lectureSlotId: '',
            tutorialSlotId: '',
            labSlotId: ''
          }
        : course
    ));
  }

  function slotsFor(offering, type) {
    return (offering?.slots || [])
      .filter(slot => slot.type === type)
      .sort((a, b) => a.groupNumber - b.groupNumber);
  }

  function resetForm() {
    setStep(0);
    setMajor('CS');
    setSemester(3);
    setGroupNumber(1);
    setCourses([emptyCourse()]);
    setSelectedTemplate(null);
  }

  async function saveTemplate(event) {
    event.preventDefault();
    if (clashes.length) { showToast('Resolve the overlapping meetings before creating the template.', 'error'); return; }
    setBusy(true);
    setError('');
    setNotice('');

    try {
      const body = {
        term: termId,
        major,
        semester: Number(semester),
        groupNumber: Number(groupNumber),
        courses
      };

      const data = await api('/schedule-templates', {
        method: 'POST',
        body
      });

      setNotice(data.message);
      setTemplates(current => [...current, data.template]);
      setSelectedTemplate(data.template);
      setMajor(data.template.major);
      setSemester(data.template.semester);
      setGroupNumber(data.template.groupNumber);
      setCourses(data.template.courses.map(course => ({
        course: course.course?._id || course.course,
        offering: course.offering?._id || course.offering,
        lectureSlotId: course.lectureSlotId || '',
        tutorialSlotId: course.tutorialSlotId || '',
        labSlotId: course.labSlotId || ''
      })));
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally {
      setBusy(false);
    }
  }

  function editTemplate(template) {
    setStep(0);
    setSelectedTemplate(template);
    setMajor(template.major);
    setSemester(template.semester);
    setGroupNumber(template.groupNumber);
    setCourses(template.courses.map(course => ({
      course: course.course?._id || course.course,
      offering: course.offering?._id || course.offering,
      lectureSlotId: course.lectureSlotId || '',
      tutorialSlotId: course.tutorialSlotId || '',
      labSlotId: course.labSlotId || ''
    })));
  }

  async function updateTemplate(event) {
    event.preventDefault();
    if (!selectedTemplate) return;
    if (clashes.length) { showToast('Resolve the overlapping meetings before updating the template.', 'error'); return; }

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const data = await api('/schedule-templates/' + encodeURIComponent(selectedTemplate._id), {
        method: 'PATCH',
        body: {
          term: termId,
          major,
          semester: Number(semester),
          groupNumber: Number(groupNumber),
          courses,
          status: selectedTemplate.status
        }
      });

      setNotice(data.message);
      setTemplates(current =>
        current.map(template =>
          template._id === data.template._id ? data.template : template
        )
      );
      setSelectedTemplate(data.template);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally {
      setBusy(false);
    }
  }

  async function assignStudent(event) {
    event.preventDefault();
    if (assignmentReason || termLoading) return;
    if (!await askToConfirm(`Assign ${assignmentStudent.user?.fullName || assignmentStudent.studentId} to study group ${assignGroup}? This replaces their current schedule for the selected term.`, { title: 'Confirm schedule assignment' })) return;
    setBusy(true);
    setError('');
    setNotice('');

    try {
      const data = await api('/schedule-templates/assign-student', {
        method: 'POST',
        body: {
          studentId: selectedStudent,
          term: termId,
          groupNumber: Number(assignGroup)
        }
      });

      setNotice(data.message);
    } catch (err) {
      setError(err.message);
      if (err.status === 401) onError(err);
    } finally {
      setBusy(false);
    }
  }

  const publishedTemplateCount = templates.filter(template => template.status === 'Published').length;
  const savedTemplate = templates.find(template => template._id === selectedTemplate?._id);
  const qualityCourses = entries => entries.map(entry => ({
    course: entry.course?._id || entry.course, offering: entry.offering?._id || entry.offering,
    lectureSlotId: entry.lectureSlotId || '', tutorialSlotId: entry.tutorialSlotId || '', labSlotId: entry.labSlotId || ''
  }));
  const qualityUnsaved = savedTemplate && (savedTemplate.major !== major || Number(savedTemplate.semester) !== Number(semester) ||
    Number(savedTemplate.groupNumber) !== Number(groupNumber) || savedTemplate.status !== selectedTemplate.status ||
    JSON.stringify(qualityCourses(savedTemplate.courses)) !== JSON.stringify(qualityCourses(courses)));

  return (
    <section className="std-schedules" aria-label="Standard schedules">
      <header className="std-hero">
        <div className="std-hero-copy">
          <span className="std-hero-icon" aria-hidden="true">
            <Icon name="grid" size={24} />
          </span>
          <h2>Standard Schedule Management</h2>
        </div>

        <div className="std-hero-term">
          <label>
            Academic year and term
            <select value={termId} disabled={busy} onChange={event => {
              setTermId(event.target.value);
              resetForm();
              setSelectedStudent('');
              setOfferings([]);
              setTemplates([]);
              setSelectedTemplate(null);
              setError('');
              setNotice('');
            }}>
              <option value="">Select an academic term</option>
              {terms.map(term => (
                <option key={term._id} value={term._id}>
                  {termLabel(term)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      {(error || notice) && (
        <div className="std-feedback">
          {error && <div className="alert error" role="alert"><p>{error}</p>
            <ActionButton type="button" className="secondary" disabled={busy || termLoading} onClick={() => {
              setError(''); setLoadedTerm(''); setReload(value => value + 1);
            }}>Retry loading schedules</ActionButton>
          </div>}
          {notice && <p className="alert success" role="status">{notice}</p>}
        </div>
      )}

      {!termId && (
        <div className="std-empty">
          <span className="std-empty-icon" aria-hidden="true">
            <Icon name="calendar" size={24} />
          </span>
          <h2>Choose an academic term</h2>
          <p>Select a term above to create templates, configure study groups, and assign normal students.</p>
        </div>
      )}

      {termId && (
        <>
          {termLoading && <LoadingIndicator label="Loading published offerings, templates and students" />}

          {!termLoading && (
            <div className="std-stats" aria-label="Term schedule summary">
              <article className="std-stat-card stat-black">
                <span className="std-stat-icon" aria-hidden="true"><Icon name="book" size={20} /></span>
                <div>
                  <strong>{offerings.length}</strong>
                  <span>Published course offerings</span>
                </div>
              </article>
              <article className="std-stat-card stat-red">
                <span className="std-stat-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
                <div>
                  <strong>{templates.length}</strong>
                  <span>Templates ({publishedTemplateCount} published)</span>
                </div>
              </article>
              <article className="std-stat-card stat-gold">
                <span className="std-stat-icon" aria-hidden="true"><Icon name="people" size={20} /></span>
                <div>
                  <strong>{students.length}</strong>
                  <span>Normal students</span>
                </div>
              </article>
            </div>
          )}

          <div className="std-wizard-card">
            <div className="std-wizard-header">
              <h2>{selectedTemplate ? 'Update standard schedule template' : 'Create standard schedule template'}</h2>
              <span className={`std-mode-pill${selectedTemplate ? ' is-editing' : ''}`}>
                {selectedTemplate ? `${selectedTemplate.major} · Sem ${selectedTemplate.semester} · Grp ${selectedTemplate.groupNumber}` : 'New template'}
              </span>
            </div>

            <div className="std-wizard-body">
              <form onSubmit={submitStep}>
                <nav aria-label="Schedule template progress">
                  <ol className="template-stepper">
                    {templateSteps.map((label, index) => (
                      <li key={label} className={index < step ? 'completed' : index === step ? 'active' : ''} aria-current={index === step ? 'step' : undefined} aria-label={`${index + 1}. ${label} — ${index < step ? 'Completed' : index === step ? 'Current step' : 'Upcoming'}`}>
                        <span className="template-step-number" aria-hidden="true">{index + 1}</span>
                        <span>{label}</span>
                      </li>
                    ))}
                  </ol>
                </nav>

                {step === 0 && (
                  <div className="std-step-panel" key="step-0">
                    <div className="std-template-picker">
                      <label>
                        Schedule template
                        <select value={selectedTemplate?._id || ''} disabled={busy || termLoading} onChange={event => {
                          const template = templates.find(item => item._id === event.target.value);
                          if (template) editTemplate(template);
                          else resetForm();
                        }}>
                          <option value="">Create a new template</option>
                          {templates.map(template => (
                            <option key={template._id} value={template._id}>
                              {template.major} — Semester {template.semester} — Group {template.groupNumber} — {template.status}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="std-details-grid">
                      <label>
                        Major
                        <input value={major} onChange={event => setMajor(event.target.value)} required />
                      </label>

                      <label>
                        Semester
                        <input
                          type="number"
                          min="1"
                          value={semester}
                          onChange={event => setSemester(event.target.value)}
                          required
                        />
                      </label>

                      <label>
                        Study group number
                        <input
                          type="number"
                          min="1"
                          value={groupNumber}
                          onChange={event => setGroupNumber(event.target.value)}
                          required
                        />
                      </label>

                      {selectedTemplate && (
                        <label>
                          Status
                          <select
                            value={selectedTemplate.status || 'Draft'}
                            onChange={event =>
                              setSelectedTemplate({
                                ...selectedTemplate,
                                status: event.target.value
                              })
                            }
                          >
                            <option value="Draft">Draft</option>
                            <option value="Published">Published</option>
                          </select>
                        </label>
                      )}
                    </div>
                  </div>
                )}

                {step === 1 && (
                  <div className="std-step-panel" key="step-1">
                    <div className="std-course-list">
                      {courses.map((course, index) => {
                        const offering = offerings.find(item => item._id === course.offering);

                        return (
                          <div className="std-course-card" key={index}>
                            <div className="std-course-card-head">
                              <h3><span className="std-course-num">{index + 1}</span>Course {index + 1}</h3>
                              {courses.length > 1 && (
                                <ActionButton
                                  type="button"
                                  className="secondary danger"
                                  onClick={() => setCourses(current => current.filter((_, i) => i !== index))}
                                >
                                  Remove course
                                </ActionButton>
                              )}
                            </div>

                            <label>
                              Published course offering
                              <select
                                value={course.offering}
                                onChange={event => chooseOffering(index, event.target.value)}
                                required
                              >
                                <option value="">Select a published offering</option>
                                {offerings.map(item => (
                                  <option key={item._id} value={item._id}>
                                    {item.course?.courseCode} — {item.course?.title}
                                  </option>
                                ))}
                              </select>
                            </label>

                            {offering && (
                              <div className="std-slots-grid">
                                {components.map(type => {
                                  const field =
                                    type === 'Lecture'
                                      ? 'lectureSlotId'
                                      : type === 'Tutorial'
                                        ? 'tutorialSlotId'
                                        : 'labSlotId';

                                  const slots = slotsFor(offering, type);

                                  return (
                                    <div className="std-slot-box" data-slot-type={type} key={type}>
                                      <label>
                                        {type} slot
                                        <select
                                          value={course[field]}
                                          onChange={event => updateCourse(index, field, event.target.value)}
                                        >
                                          <option value="">No {type.toLowerCase()} slot</option>
                                          {slots.map(slot => (
                                            <option key={slot.slotId} value={slot.slotId}>
                                              Group {slot.groupNumber} — {meetingsFor(slot).map(meetingLabel).join(' | ')} — {slot.remainingCapacity ?? (slot.maxCapacity - (slot.assignedCount || 0))} seats left ({slot.assignedCount || 0}/{slot.maxCapacity})
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="std-add-course-row">
                      <ActionButton type="button" className="secondary" onClick={() => setCourses(current => [...current, emptyCourse()])}>Add course</ActionButton>
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <section className="std-step-panel" key="step-2" aria-label="Review schedule template">
                    <dl className="std-review-summary">
                      <div><dt>Academic year and term</dt><dd>{termLabel(terms.find(term => term._id === termId))}</dd></div>
                      <div><dt>Major</dt><dd>{major}</dd></div>
                      <div><dt>Semester</dt><dd>{semester}</dd></div>
                      <div><dt>Study group number</dt><dd>{groupNumber}</dd></div>
                      {selectedTemplate && <div><dt>Status</dt><dd>{selectedTemplate.status || 'Draft'}</dd></div>}
                    </dl>
                    <div className="std-review-courses">
                      {courses.map((course, index) => {
                        const offering = offerings.find(item => item._id === course.offering);
                        return <div className="std-review-course-card" key={index}>
                          <h3>{offering?.course?.courseCode} — {offering?.course?.title}</h3>
                          <div className="std-review-slots">
                            {components.map(type => {
                              const field = type === 'Lecture' ? 'lectureSlotId' : type === 'Tutorial' ? 'tutorialSlotId' : 'labSlotId';
                              const slot = slotsFor(offering, type).find(item => item.slotId === course[field]);
                              return <p className="std-review-slot-row" key={type}>
                                <span className="std-review-slot-tag" data-slot-type={type}>{type}</span>
                                <span>{slot ? `Group ${slot.groupNumber} — ${meetingsFor(slot).map(meetingLabel).join(' | ')}` : `No ${type.toLowerCase()} slot`}</span>
                              </p>;
                            })}
                          </div>
                        </div>;
                      })}
                    </div>
                  </section>
                )}

                {step > 0 && clashes.length > 0 && <section className="alert error" role="status" aria-label="Scheduling conflicts">
                  <strong>Scheduling conflicts</strong><p>Choose different meeting groups before saving this template.</p>
                  <ul>{clashes.map(clash => <li key={clash}>{clash}</li>)}</ul>
                </section>}

                {stepReason && <p className="std-step-hint" role="status"><Icon name="clock" size={15} />{stepReason}</p>}

                <div className="offering-actions template-navigation">
                  {step > 0 && <button type="button" className="secondary action-button" disabled={busy} onClick={() => goToStep(step - 1)}>Back</button>}
                  <button type="button" className="secondary action-button template-cancel" disabled={busy} onClick={() => { resetForm(); showToast('Template changes cancelled.'); }}>Cancel changes</button>
                  {step < 2 ? <ActionButton key="next" type="submit" className="primary" disabled={busy || termLoading || Boolean(stepReason) || (step > 0 && Boolean(clashes.length))} title={termLoading ? 'Wait for the selected term to load' : stepReason || (step > 0 && clashes.length ? 'Resolve scheduling conflicts before continuing' : undefined)}>Next</ActionButton> :
                  <ActionButton key="save" type="submit" className="primary" disabled={busy || termLoading || Boolean(clashes.length) || Boolean(invalidReason)} title={termLoading ? 'Wait for the selected term to load' : invalidReason || (clashes.length ? 'Resolve scheduling conflicts before saving' : undefined)}>
                    {busy ? 'Saving…' : selectedTemplate ? 'Update template' : 'Create template'}
                  </ActionButton>}
                </div>

                {step > 0 && courses.some(course => course.offering) && <details className="schedule-preview std-preview"><summary>Preview weekly timetable</summary><WeeklyCalendar schedule={schedulePreview(courses, offerings)} /></details>}
              </form>
              {savedTemplate && <ScheduleQualityAssessment key={`quality-${savedTemplate._id}-${savedTemplate.updatedAt}`}
                className="std-preview" path={`/quality-assessments/templates/${encodeURIComponent(savedTemplate._id)}`}
                body={{ expectedUpdatedAt: savedTemplate.updatedAt }} disabled={busy || termLoading} onError={onError}
                blockedReason={qualityUnsaved ? 'Save your template changes before generating an assessment.' : ''} />}
            </div>
          </div>

          <details className="template-assignment">
            <summary>
              <h2>
                <span className="std-assign-title">
                  <span className="std-assign-icon" aria-hidden="true"><Icon name="people" size={18} /></span>
                  Assign schedules
                </span>
                <Icon name="chevron" size={20} />
              </h2>
            </summary>

            <form onSubmit={assignStudent}>
              <div className="std-assign-grid">
                <label>
                  Normal student
                  <select
                    value={selectedStudent}
                    onChange={event => setSelectedStudent(event.target.value)}
                    required
                  >
                    <option value="">Select a normal student</option>
                    {students.map(student => (
                      <option key={student._id} value={student._id}>
                        {student.user?.fullName || 'Student'} — {student.studentId} — {student.major}, semester {student.currentSemester}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Study group number
                  <input
                    type="number"
                    min="1"
                    value={assignGroup}
                    onChange={event => setAssignGroup(event.target.value)}
                    required
                  />
                </label>
              </div>

              {assignmentReason && <p className="std-step-hint" id="assignment-reason" role="status"><Icon name="clock" size={15} />{assignmentReason}</p>}
              {assignmentClashes.length > 0 && <div className="alert error" role="status"><strong>Template scheduling conflicts</strong><ul>{assignmentClashes.map(clash => <li key={clash}>{clash}</li>)}</ul></div>}
              {assignmentTemplate && <p className="std-match-banner"><Icon name="check" size={16} />Matching published template: {assignmentTemplate.major} · Semester {assignmentTemplate.semester} · Group {assignmentTemplate.groupNumber} · {assignmentTemplate.courses.length} courses.</p>}

              <div className="std-assign-actions">
                <ActionButton type="submit" className="primary" disabled={busy || termLoading || Boolean(assignmentReason)} title={assignmentReason || undefined} aria-describedby="assignment-reason">
                  {busy ? 'Assigning…' : 'Assign student'}
                </ActionButton>
              </div>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
