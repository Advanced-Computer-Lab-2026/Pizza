import { useEffect, useState } from 'react';
import { api } from './api';

const components = ['Lecture', 'Tutorial', 'Lab'];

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

  useEffect(() => {
    api('/schedule-templates/terms')
      .then(data => setTerms(data.terms || []))
      .catch(err => {
        setError(err.message);
        if (err.status === 401) onError(err);
      });
  }, [onError]);

  useEffect(() => {
    if (!termId) {
      setOfferings([]);
      setTemplates([]);
      return;
    }

    Promise.all([
      api('/schedule-templates/published-offerings?term=' + encodeURIComponent(termId)),
      api('/schedule-templates?term=' + encodeURIComponent(termId)),
      api('/students?studentType=Normal')
    ])
      .then(([offeringData, templateData, studentData]) => {
        setOfferings((offeringData.offerings || []).filter(item => item.isPublished));
        setTemplates(templateData.templates || []);
        setStudents(studentData.students || []);
      })
      .catch(err => {
        setError(err.message);
        if (err.status === 401) onError(err);
      });
  }, [termId, onError]);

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
    setMajor('CS');
    setSemester(3);
    setGroupNumber(1);
    setCourses([emptyCourse()]);
    setSelectedTemplate(null);
  }

  async function saveTemplate(event) {
    event.preventDefault();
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

  const selectedTerm = terms.find(term => term._id === termId);

  return (
    <section className="offering-browser">
      <div className="profile-card">
        <h2>Standard Schedule Management</h2>
        <p className="muted">
          Create and update published standard schedules, then assign normal students to their study group.
        </p>

        {error && <p className="alert error" role="alert">{error}</p>}
        {notice && <p className="alert success" role="status">{notice}</p>}

        <label>
          Academic year and term
          <select value={termId} disabled={busy} onChange={event => {
            setTermId(event.target.value);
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

      {!termId && (
        <div className="empty">
          <h2>Choose an academic term</h2>
          <p>Select a term to manage its standard schedules.</p>
        </div>
      )}

      {termId && (
        <>
          {templates.length > 0 && (
            <div className="profile-card">
              <h2>Existing standard schedule templates</h2>

              <label>
                Select template to update
                <select
                  value={selectedTemplate?._id || ''}
                  disabled={busy}
                  onChange={event => {
                    const template = templates.find(
                      item => item._id === event.target.value
                    );

                    if (template) {
                      editTemplate(template);
                    } else {
                      resetForm();
                    }
                  }}
                >
                  <option value="">Create a new template</option>

                  {templates.map(template => (
                    <option key={template._id} value={template._id}>
                      {template.major} — Semester {template.semester} — Group {template.groupNumber} — {template.status}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="profile-card">
            <h2>{selectedTemplate ? 'Update standard schedule template' : 'Create standard schedule template'}</h2>

            <form onSubmit={selectedTemplate ? updateTemplate : saveTemplate}>
              <div className="form-grid">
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

              <h3>Courses and selected slots</h3>

              {courses.map((course, index) => {
                const offering = offerings.find(item => item._id === course.offering);

                return (
                  <div className="profile-card" key={index}>
                    <h3>Course {index + 1}</h3>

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
                      <>
                        {components.map(type => {
                          const field =
                            type === 'Lecture'
                              ? 'lectureSlotId'
                              : type === 'Tutorial'
                                ? 'tutorialSlotId'
                                : 'labSlotId';

                          const slots = slotsFor(offering, type);

                          return (
                            <label key={type}>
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
                          );
                        })}
                      </>
                    )}

                    {courses.length > 1 && (
                      <button
                        type="button"
                        className="secondary danger"
                        onClick={() => setCourses(current => current.filter((_, i) => i !== index))}
                      >
                        Remove course
                      </button>
                    )}
                  </div>
                );
              })}

              <div className="offering-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setCourses(current => [...current, emptyCourse()])}
                >
                  Add course
                </button>

                <button type="submit" className="primary" disabled={busy}>
                  {busy ? 'Saving…' : selectedTemplate ? 'Update template' : 'Create template'}
                </button>

                {selectedTemplate && (
                  <button type="button" className="secondary" disabled={busy} onClick={resetForm}>
                    Create another template
                  </button>
                )}
              </div>
            </form>
          </div>

          <div className="profile-card">
            <h2>Assign normal student to standard schedule group</h2>

            <form onSubmit={assignStudent}>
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

              <button type="submit" className="primary" disabled={busy || !selectedStudent}>
                {busy ? 'Assigning…' : 'Assign student'}
              </button>
            </form>

            <p className="muted">
              Assignment creates or replaces the student's schedule from the published template. Slot capacity is validated atomically — if a slot is full, the assignment will be rejected.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
