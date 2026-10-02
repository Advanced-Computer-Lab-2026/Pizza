# Pizza

## Advisor assignment (Sprint 1 requirements 14 and 15)

Coordinators can open **Students → View**, select an active advisor and save the
assignment. Only advising students are eligible. Reassignment retains schedules,
requests and graduation plans, closes the prior advisor history entry and records
the new advisor, time and coordinator. Legacy assignments without history are
retained with an unknown original start date.

Advising students see their assigned advisor's name and GUC email under
**My profile**, or **Not assigned** when no advisor has been assigned.

Assignment and history writes use MongoDB transactions, requiring a replica set
(including a single-node replica set) or sharded deployment.

Run the isolated HTTP regression tests from `server`:

```sh
node --test tests/advisor-assignment.test.js
```

These tests use model doubles; they do not replace integration testing against
a MongoDB replica set.
