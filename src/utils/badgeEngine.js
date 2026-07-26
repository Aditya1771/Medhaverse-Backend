// Thresholds for solved problems
const MILESTONES = [
    { id: '1-solved', count: 1 },
    { id: '5-solved', count: 5 },
    { id: '10-solved', count: 10 },
    { id: '25-solved', count: 25 },
    { id: '50-solved', count: 50 },
    { id: '100-solved', count: 100 },

];

const checkAndAwardBadges = async (user, ProblemModel) => {
    const solvedCount = user.problemSolved.length;
    const currentBadgeIds = user.badges.map(b => b.badgeId);
    let newlyEarned = [];

    // 1. Check Solving Milestones
    MILESTONES.forEach(milestone => {
        if (solvedCount >= milestone.count && !currentBadgeIds.includes(milestone.id)) {
            newlyEarned.push({ badgeId: milestone.id });
        }
    });

    // 2. Check Creation Milestone (Optional)
    const createdCount = await ProblemModel.countDocuments({ problemCreator: user._id });
    if (createdCount >= 1 && !currentBadgeIds.includes('creator-1')) {
        newlyEarned.push({ badgeId: 'creator-1' });
    }

    if (newlyEarned.length > 0) {
        user.badges.push(...newlyEarned);
        // We don't call save() here, we let the controller handle it to keep transactions clean
    }
    
    return newlyEarned.map(b => b.badgeId);
};

module.exports = { checkAndAwardBadges };