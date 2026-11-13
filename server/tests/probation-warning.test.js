const assert = require('node:assert/strict');
const { test } = require('node:test');

const AcademicStandingHistory = require('../models/AcademicStandingHistory');
const AcademicTerm = require('../models/AcademicTerm');
const StudentProfile = require('../models/StudentProfile');

const { recordAcademicStanding } =
    require('../services/academicStandingService');

function setupMocks({
    currentStanding = 'Probation',
    previousStanding = 'Probation',
    alreadySent = false,
    emailSucceeds = true
} = {}) {
    const original = {
        termFind: AcademicTerm.find,
        termFindById: AcademicTerm.findById,
        studentFind: StudentProfile.findById,
        historyFindOneAndUpdate: AcademicStandingHistory.findOneAndUpdate,
        historyFindOne: AcademicStandingHistory.findOne,
        historyUpdateOne: AcademicStandingHistory.updateOne
    };

    const currentTerm = {
        _id: 'term-2',
        termCode: '2026-Spring'
    };

    const previousTerm = {
        _id: 'term-1',
        termCode: '2025-Winter'
    };

    const currentRecord = {
        _id: 'record-2',
        standing: currentStanding,
        warningEmailSentAt: alreadySent ? new Date() : null
    };

    const previousRecord = {
        standing: previousStanding
    };

    let emailCalls = 0;

    AcademicTerm.findById = () => ({
        lean: async () => currentTerm
    });

    AcademicTerm.find = () => ({
        sort() {
            return this;
        },
        select() {
            return this;
        },
        lean: async () => [previousTerm, currentTerm]
    });

    StudentProfile.findById = () => ({
        populate: async () => ({
            user: {
                fullName: 'Test Student',
                email: 'student@student.guc.edu.eg'
            }
        })
    });

    AcademicStandingHistory.findOneAndUpdate = async (filter, update) => {
        if (filter._id === 'record-2') {
            if (alreadySent) return null;
            currentRecord.warningEmailSentAt = update.$set.warningEmailSentAt;
            return currentRecord;
        }

        return currentRecord;
    };

    AcademicStandingHistory.findOne = async () => previousRecord;

    AcademicStandingHistory.updateOne = async () => ({ modifiedCount: 1 });

    return {
        currentTerm,
        currentRecord,
        getEmailCalls: () => emailCalls,
        sendEmail: async () => {
            emailCalls++;
            return emailSucceeds;
        },
        restore() {
            AcademicTerm.find = original.termFind;
            AcademicTerm.findById = original.termFindById;
            StudentProfile.findById = original.studentFind;
            AcademicStandingHistory.findOneAndUpdate =
                original.historyFindOneAndUpdate;
            AcademicStandingHistory.findOne = original.historyFindOne;
            AcademicStandingHistory.updateOne = original.historyUpdateOne;
        }
    };
}

test('one probation semester does not send an email', async () => {
    const mocks = setupMocks({ previousStanding: 'Good Standing' });

    try {
        const result = await recordAcademicStanding(
            {
                studentId: 'student-1',
                termId: 'term-2',
                standing: 'Probation'
            },
            { sendEmail: mocks.sendEmail }
        );

        assert.equal(result.warningEmailSent, false);
        assert.equal(mocks.getEmailCalls(), 0);
    } finally {
        mocks.restore();
    }
});

test('two consecutive probation semesters send a warning email', async () => {
    const mocks = setupMocks();

    try {
        const result = await recordAcademicStanding(
            {
                studentId: 'student-1',
                termId: 'term-2',
                standing: 'Probation'
            },
            { sendEmail: mocks.sendEmail }
        );

        assert.equal(result.warningEmailSent, true);
        assert.equal(mocks.getEmailCalls(), 1);
    } finally {
        mocks.restore();
    }
});

test('good standing in the current semester does not send an email', async () => {
    const mocks = setupMocks({ currentStanding: 'Good Standing' });

    try {
        const result = await recordAcademicStanding(
            {
                studentId: 'student-1',
                termId: 'term-2',
                standing: 'Good Standing'
            },
            { sendEmail: mocks.sendEmail }
        );

        assert.equal(result.warningEmailSent, false);
        assert.equal(mocks.getEmailCalls(), 0);
    } finally {
        mocks.restore();
    }
});

test('an already sent warning is not sent again', async () => {
    const mocks = setupMocks({ alreadySent: true });

    try {
        const result = await recordAcademicStanding(
            {
                studentId: 'student-1',
                termId: 'term-2',
                standing: 'Probation'
            },
            { sendEmail: mocks.sendEmail }
        );

        assert.equal(result.warningEmailSent, false);
        assert.equal(mocks.getEmailCalls(), 0);
    } finally {
        mocks.restore();
    }
});

test('failed email delivery can be retried', async () => {
    const mocks = setupMocks({ emailSucceeds: false });

    try {
        const result = await recordAcademicStanding(
            {
                studentId: 'student-1',
                termId: 'term-2',
                standing: 'Probation'
            },
            { sendEmail: mocks.sendEmail }
        );

        assert.equal(result.warningEmailSent, false);
        assert.equal(mocks.getEmailCalls(), 1);
    } finally {
        mocks.restore();
    }
});