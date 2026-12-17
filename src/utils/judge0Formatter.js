const STATUS_MAP = {
    0: { key: 'pending', label: 'Pending' },
    1: { key: 'in_queue', label: 'In Queue' },
    2: { key: 'processing', label: 'Processing' },
    3: { key: 'accepted', label: 'Accepted' },
    4: { key: 'wrong', label: 'Wrong Answer' },
    5: { key: 'time_limit_exceeded', label: 'Time Limit Exceeded' },
    6: { key: 'compile_error', label: 'Compilation Error' },
    7: { key: 'runtime_sigsegv', label: 'Runtime Error (SIGSEGV)' },
    8: { key: 'runtime_sigxfsz', label: 'Runtime Error (SIGXFSZ)' },
    9: { key: 'runtime_sigfpe', label: 'Runtime Error (SIGFPE)' },
    10: { key: 'runtime_sigabrt', label: 'Runtime Error (SIGABRT)' },
    11: { key: 'runtime_nzec', label: 'Runtime Error (NZEC)' },
    12: { key: 'runtime_other', label: 'Runtime Error' },
    13: { key: 'internal_error', label: 'Internal Error' },
    14: { key: 'exec_format_error', label: 'Exec Format Error' }
};

const safeDecode = (value) => {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value !== 'string') return String(value);

    const compact = value.replace(/\s+/g, '');
    if (
        compact.length >= 4 &&
        compact.length % 4 === 0 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(compact) &&
        !value.includes('\n') &&
        value.length > 40
    ) {
        try {
            const decoded = Buffer.from(compact, 'base64').toString('utf8');
            const reencoded = Buffer.from(decoded, 'utf8').toString('base64');
            if (reencoded === compact && /^[\x09\x0A\x0D\x20-\x7E]*$/.test(decoded)) {
                return decoded;
            }
        } catch (_) {}
    }

    return value;
};

const formatTestCaseResult = (test, index) => {
    const statusId = Number(test.status_id ?? test.status?.id ?? 0);
    const status = STATUS_MAP[statusId] || { key: 'unknown', label: `Unknown (${statusId})` };
    const parsedRuntime = parseFloat(test.time || 0) * 1000;
    const parsedMemory = Number(test.memory || 0);
    const result = {
        index: index + 1,
        status: status.key,
        statusId,
        statusLabel: status.label,
        passed: statusId === 3,
        runtime: Number.isFinite(parsedRuntime) && parsedRuntime >= 0 ? Math.round(parsedRuntime * 1000) / 1000 : 0,
        memory: Number.isFinite(parsedMemory) && parsedMemory >= 0 ? parsedMemory : 0,
        stdout: safeDecode(test.stdout),
        stderr: safeDecode(test.stderr),
        compileOutput: safeDecode(test.compile_output),
        message: null,
        expected: null,
        input: null
    };

    switch (statusId) {
        case 3: break;
        case 4: result.message = 'Your output does not match the expected output.'; break;
        case 5: result.message = 'Execution timed out because the code exceeded the time limit.'; break;
        case 6: result.message = 'Your code failed to compile. Fix the syntax/type errors below.'; break;
        case 7: case 8: case 9: case 10: case 11: case 12:
            result.message = `Runtime error: ${status.label}. Check for invalid memory access or runtime exceptions.`;
            break;
        case 13: case 14:
            result.message = 'The judge encountered an error. Please try again.';
            break;
        default:
            result.message = status.label;
    }

    if (statusId === 6 && !result.stderr) result.stderr = result.compileOutput;
    if (!result.stderr && result.compileOutput && statusId !== 3) result.stderr = result.compileOutput;
    return result;
};

const buildJudgeResponse = (testResults, originalTestCases = [], { showExpected = false, showInput = true } = {}) => {
    const formatted = testResults.map((test, index) => {
        const result = formatTestCaseResult(test, index);
        const original = originalTestCases[index];
        if (original) {
            if (showInput) result.input = original.input;
            if (showExpected) result.expected = original.output;
        }
        return result;
    });

    const passedCount = formatted.filter(result => result.passed).length;
    const total = formatted.length;
    const firstFail = formatted.find(result => !result.passed) || null;
    const compileError = formatted.find(result => result.status === 'compile_error') || null;
    const priority = [
        'compile_error', 'runtime_sigsegv', 'runtime_sigxfsz', 'runtime_sigfpe',
        'runtime_sigabrt', 'runtime_nzec', 'runtime_other', 'time_limit_exceeded',
        'wrong', 'internal_error', 'exec_format_error'
    ];

    let overallStatus = 'accepted';
    if (firstFail) overallStatus = priority.find(status => formatted.some(result => result.status === status)) || 'wrong';

    let userMessage;
    if (overallStatus === 'accepted') userMessage = `All ${total} test cases passed.`;
    else if (compileError) userMessage = 'Compilation Error — fix the errors below and resubmit.';
    else if (firstFail) userMessage = `Failed on test case ${firstFail.index}/${total}: ${firstFail.statusLabel}. Passed ${passedCount}/${total}.`;

    return {
        overallStatus,
        passedCount,
        total,
        runtimeMs: formatted.reduce((maximum, result) => Math.max(maximum, result.runtime || 0), 0),
        memoryKb: formatted.reduce((maximum, result) => Math.max(maximum, result.memory || 0), 0),
        firstFailure: firstFail,
        compileError: compileError ? {
            message: compileError.message,
            stderr: compileError.stderr,
            compileOutput: compileError.compileOutput
        } : null,
        cases: formatted,
        userMessage
    };
};

module.exports = { buildJudgeResponse, formatTestCaseResult, STATUS_MAP, safeDecode };
