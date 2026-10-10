require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');
const StudentProfile = require('./models/StudentProfile');
const Course = require('./models/Course');
const AcademicTerm = require('./models/AcademicTerm');

async function seedDB() {
    try {
        await connectDB();
        console.log('Connected to database for seeding...');

        // Clear existing data
        await User.deleteMany({});
        await StudentProfile.deleteMany({});
        await Course.deleteMany({});
        await AcademicTerm.deleteMany({});
        console.log('Cleaned existing data.');

        // 1. Create an Admin
        const admin = new User({
            fullName: 'Admin User',
            email: 'admin@guc.edu.eg',
            password: 'AdminPass123456!',
            role: 'Administrator'
        });
        await admin.save();

        // 2. Create an Advisor
        const advisor = new User({
            fullName: 'Dr. Sarah Smith',
            email: 'sarah.smith@guc.edu.eg',
            password: 'AdvisorPass123456!',
            role: 'Advisor',
            inAdvisingSystem: true
        });
        await advisor.save();

        // 3. Create a Coordinator
        const coordinator = new User({
            fullName: 'Prof. Mohamed Abdelrahman',
            email: 'coordinator@guc.edu.eg',
            password: 'CoordinatorPass123456!',
            role: 'Coordinator'
        });
        await coordinator.save();

        // 4. Create an unassigned Faculty/Staff to test "Add Advisor" feature
        const testStaff = new User({
            fullName: 'Dr. Tarek Mahmoud',
            email: 'tarek.mahmoud@guc.edu.eg',
            password: 'StaffPass123456!',
            role: 'Advisor',
            inAdvisingSystem: false
        });
        await testStaff.save();

        // 3. Create some Students
        const studentsData = [
            { fullName: 'Nour Mohamed', email: 'nour.sobh@student.guc.edu.eg', password: 'NourPass123456!' },
            { fullName: 'Youssef Medhat', email: 'youssif.eissa@student.guc.edu.eg', password: 'YoussefPass123456!' },
            { fullName: 'Omar Ahmed', email: 'omar.ahmed@student.guc.edu.eg', password: 'OmarPass123456!' },
        ];

        const createdStudents = [];
        for (const s of studentsData) {
            const student = new User({
                ...s,
                role: 'Student'
            });
            await student.save();
            createdStudents.push(student);
        }
        console.log('Users created and hashed successfully.');

        // 4. Create Student Profiles
        const profiles = createdStudents.map((student, index) => ({
            user: student._id,
            studentId: `61-${10000 + index}`,
            faculty: 'Computer Science',
            studentType: 'Normal',
            major: 'Computer Science',
            currentSemester: 3,
            cumulativeGPA: 3.5,
        }));
        await StudentProfile.insertMany(profiles);
        console.log('Student profiles created.');

        // 5. Create Academic Terms
        await AcademicTerm.create({
            year: 2024,
            season: 'Spring',
            termCode: 'SPR2024',
            termStart: new Date('2024-01-01'),
            termEnd: new Date('2024-06-30'),
            teachingStart: new Date('2024-01-15'),
            teachingEnd: new Date('2024-06-15'),
            advisingDeadline: new Date('2024-01-20'),
            swapDeadline: new Date('2024-02-01'),
            isCurrent: true
        });

        // 6. Create some Courses
        const coursesData = [
            {
                courseCode: 'CS101',
                title: 'Introduction to Programming',
                credits: 3,
                courseType: 'Core',
                faculty: 'Computer Science',
                major: 'Computer Science',
                recommendedSemester: 1,
                offeringSeason: 'Winter'
            },
            {
                courseCode: 'CS202',
                title: 'Data Structures',
                credits: 3,
                courseType: 'Core',
                faculty: 'Computer Science',
                major: 'Computer Science',
                recommendedSemester: 2,
                offeringSeason: 'Spring'
            },
            {
                courseCode: 'CS303',
                title: 'Operating Systems',
                credits: 3,
                courseType: 'Core',
                faculty: 'Computer Science',
                major: 'Computer Science',
                recommendedSemester: 3,
                offeringSeason: 'Winter'
            },
            {
                courseCode: 'MATH101',
                title: 'Calculus I',
                credits: 4,
                courseType: 'Huma',
                faculty: 'Mathematics',
                major: 'All',
                recommendedSemester: 1,
                offeringSeason: 'Spring'
            },
        ];
        await Course.insertMany(coursesData);
        console.log('Courses created.');

        console.log('\n✅ Database seeded successfully!');
        console.log('Test credentials:');
        console.log('Admin: admin@guc.edu.eg / AdminPass123456!');
        console.log('Coordinator: coordinator@guc.edu.eg / CoordinatorPass123456!');
        console.log('Advisor (Active): sarah.smith@guc.edu.eg / AdvisorPass123456!');
        console.log('Staff (Not in advising system yet): tarek.mahmoud@guc.edu.eg / StaffPass123456!');
        console.log('Student: nour.sobh@student.guc.edu.eg / NourPass123456!');
        process.exit(0);
    } catch (error) {
        console.error('❌ Error seeding database:', error);
        process.exit(1);
    }
}

seedDB();
