export default function RegisteredCourses({ registration }) {
  return <section className="registered-courses" aria-labelledby="registered-courses-heading">
    <h2 id="registered-courses-heading">Registered courses</h2>
    {!registration ? <p className="muted">This schedule is still a draft. Registered courses and credit hours will appear once it is processed.</p>
      : <>
        {registration.courses.length === 0 ? <p>No registered courses for the current term.</p>
          : <div className="registered-courses-scroll">
            <table>
              <caption>Registered courses for the current academic term</caption>
              <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col">Credit hours</th></tr></thead>
              <tbody>{registration.courses.map(course => <tr key={course.id}>
                <td>{course.courseCode || 'Unavailable'}</td><td>{course.courseName || 'Course details unavailable'}</td>
                <td>{course.creditHours ?? 'Unavailable'}</td>
              </tr>)}</tbody>
              <tfoot><tr><th scope="row" colSpan={2}>Total registered credit hours</th><td>{registration.totalCreditHours ?? 'Unavailable'}</td></tr></tfoot>
            </table>
          </div>}
        {registration.courses.length === 0 && <p><strong>Total registered credit hours: 0</strong></p>}
        {registration.totalCreditHours === null && <p className="alert error" role="status">Some course credit hours are unavailable. The total cannot be calculated until the course records are corrected.</p>}
      </>}
  </section>;
}
