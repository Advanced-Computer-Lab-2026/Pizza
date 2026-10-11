const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');
const StudentProfile = require('./models/StudentProfile');
const AcademicTerm = require('./models/AcademicTerm');
const Course = require('./models/Course');
const CourseOffering = require('./models/CourseOffering');
const ScheduleTemplate = require('./models/ScheduleTemplate');
const Schedule = require('./models/Schedule');
const SchedulingPreference = require('./models/SchedulingPreference');
const Request = require('./models/Request').Request;
const RequestHistory = require('./models/RequestHistory');
const ScheduleActivity = require('./models/ScheduleActivity');
const Wallet = require('./models/Wallet');
const WalletTransaction = require('./models/WalletTransaction');
const PaymentTransaction = require('./models/PaymentTransaction');
const DeferredCharge = require('./models/DeferredCharge');
const AcademicHistory = require('./models/AcademicHistory');
const GraduationPlan = require('./models/GraduationPlan');
const Notification = require('./models/Notification');
const CalendarIntegration = require('./models/CalendarIntegration');

async function testModels() {
    try {
        // We don't actually need a live DB connection just to check if schemas compile,
        // but calling mongoose.model ensures the schemas are valid.
        console.log("Checking model compilation...");

        const models = [
            User, StudentProfile, AcademicTerm, Course, CourseOffering,
            ScheduleTemplate, Schedule, SchedulingPreference, Request,
            RequestHistory, ScheduleActivity, Wallet, WalletTransaction,
            PaymentTransaction, DeferredCharge, AcademicHistory,
            GraduationPlan, Notification, CalendarIntegration
        ];

        models.forEach(m => {
            console.log(`✅ Model ${m.modelName} loaded successfully.`);
        });

        console.log("\nAll models compiled successfully! No syntax or schema definition errors found.");
    } catch (error) {
        console.error("\n❌ Model compilation failed!");
        console.error(error);
        process.exit(1);
    }
}

testModels();
