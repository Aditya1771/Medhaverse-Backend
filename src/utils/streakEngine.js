// utils/streakEngine.js

const updateStreak = async (user) => {
    const now = new Date();
    
    // --- 1. Generate Date Key in LOCAL TIME (YYYY-MM-DD) ---
    // This ensures that "Today" in your streak is the same "Today" in your heatmap
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const dateKey = `${year}-${month}-${day}`; 
    
    // --- 2. HEATMAP LOGIC (Robust Map handling) ---
    if (!user.submissionCalendar || typeof user.submissionCalendar.get !== 'function') {
        user.submissionCalendar = new Map(
            user.submissionCalendar && typeof user.submissionCalendar === 'object'
                ? Object.entries(user.submissionCalendar)
                : []
        );
    }
    
    const currentDayCount = user.submissionCalendar.get(dateKey) || 0;
    user.submissionCalendar.set(dateKey, currentDayCount + 1);
    
    // Tell Mongoose the Map has changed
    user.markModified('submissionCalendar');

    // --- 3. STREAK LOGIC (Day difference using rounded midnight math) ---
    const todayMidNight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const oneDayInMs = 24 * 60 * 60 * 1000;
    let notification = null;

    if (!user.lastSolvedDate) {
        user.currentStreak = 1;
        user.longestStreak = 1;
        notification = { title: "Streak Started!", message: "You've started your first streak!", type: "streak" };
    } else {
        const lastDate = new Date(user.lastSolvedDate);
        const lastSolvedMidNight = new Date(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate()).getTime();
        const daysDiff = Math.round((todayMidNight - lastSolvedMidNight) / oneDayInMs);

        if (daysDiff === 1) {
            // Solved on the consecutive day
            user.currentStreak = (user.currentStreak || 0) + 1;
            if (user.currentStreak % 5 === 0) {
                notification = { title: "Streak Milestone!", message: `You've reached a ${user.currentStreak} day streak.`, type: "streak" };
            }
            if (user.currentStreak > (user.longestStreak || 0)) {
                user.longestStreak = user.currentStreak;
            }
        } else if (daysDiff > 1) {
            // Missed one or more days
            user.currentStreak = 1;
            notification = { title: "Streak Reset", message: "A new journey begins today!", type: "streak" };
        } else if (daysDiff === 0 && (!user.currentStreak || user.currentStreak === 0)) {
            // If streak was 0 earlier today and now solving first problem today
            user.currentStreak = 1;
            if ((user.longestStreak || 0) < 1) {
                user.longestStreak = 1;
            }
            notification = { title: "Streak Started!", message: "You've started your daily streak!", type: "streak" };
        }
    }

    user.lastSolvedDate = now;

    // --- 4. NOTIFICATION ENQUEUEING (Guaranteed cap of 20) ---
    if (notification) {
        if (!Array.isArray(user.notifications)) user.notifications = [];
        user.notifications.unshift({
            ...notification,
            createdAt: new Date(),
            read: false
        });
        while (user.notifications.length > 20) {
            user.notifications.pop();
        }
        user.markModified('notifications');
    }

    return notification; 
};

const validateStreak = (user) => {
    if (!user || !user.lastSolvedDate) return false;
    
    const now = new Date();
    const todayMidNight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const lastDate = new Date(user.lastSolvedDate);
    const lastSolvedMidNight = new Date(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate()).getTime();
    const oneDayInMs = 24 * 60 * 60 * 1000;
    const daysDiff = Math.round((todayMidNight - lastSolvedMidNight) / oneDayInMs);
    
    // If more than 1 day has elapsed without a solve, the streak expires
    if (daysDiff > 1 && user.currentStreak > 0) {
        if (!Array.isArray(user.notifications)) user.notifications = [];
        user.notifications.unshift({
            title: "Streak Lost",
            message: `Your ${user.currentStreak} day streak has expired.`,
            type: "system",
            createdAt: new Date(),
            read: false
        });
        while (user.notifications.length > 20) {
            user.notifications.pop();
        }
        user.currentStreak = 0;
        user.markModified('notifications');
        return true; // indicates user state modified
    }
    return false;
};

module.exports = { updateStreak, validateStreak };
