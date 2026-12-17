const axios = require('axios');

const JUDGE0_URL = 'https://judge0-ce.p.rapidapi.com';

const getLanguageById = (lang) => {
    const language = {
        'c++': 54,
        java: 62,
        javascript: 63
    };
    return language[lang?.toLowerCase()];
};

const toBase64 = (value) => {
    if (value === null || value === undefined) return undefined;
    return Buffer.from(String(value), 'utf8').toString('base64');
};

const fromBase64 = (value) => {
    if (value === null || value === undefined || value === '') return '';
    try {
        return Buffer.from(String(value), 'base64').toString('utf8');
    } catch (_) {
        return String(value);
    }
};

const JUDGE0_BATCH_SIZE = 20;

const chunkArray = (items, size) => {
    const chunks = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
};

const submitBatch = async (submissions) => {
    if (!Array.isArray(submissions) || submissions.length === 0) {
        throw new Error('submitBatch: submissions array cannot be empty');
    }

    const encodedSubmissions = submissions.map((submission) => ({
        language_id: submission.language_id,
        source_code: toBase64(submission.source_code),
        stdin: toBase64(submission.stdin),
        expected_output: toBase64(submission.expected_output),
        cpu_time_limit: submission.cpu_time_limit ?? 2,
        memory_limit: submission.memory_limit ?? 262144
    }));

    const batches = chunkArray(encodedSubmissions, JUDGE0_BATCH_SIZE);
    const allTokens = [];

    try {
        for (const batch of batches) {
            const response = await axios.request({
                method: 'POST',
                url: `${JUDGE0_URL}/submissions/batch`,
                params: { base64_encoded: 'true' },
                headers: {
                    'x-rapidapi-key': process.env.JUDGE0_KEY,
                    'x-rapidapi-host': 'judge0-ce.p.rapidapi.com',
                    'Content-Type': 'application/json'
                },
                data: { submissions: batch }
            });

            const batchData = Array.isArray(response.data) ? response.data : [];
            if (batchData.length !== batch.length || batchData.some((item) => !item?.token)) {
                throw new Error('Judge0 returned invalid submission tokens');
            }
            allTokens.push(...batchData);
        }
        return allTokens;
    } catch (error) {
        console.error('Batch submission error:', error.response?.data || error.message);
        throw error;
    }
};

const waiting = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const fetchBatchTokens = async (tokensChunk) => {
    let attempts = 0;
    const maxAttempts = 45;

    while (attempts < maxAttempts) {
        try {
            const response = await axios.request({
                method: 'GET',
                url: `${JUDGE0_URL}/submissions/batch`,
                params: {
                    tokens: tokensChunk.join(','),
                    base64_encoded: 'true',
                    fields: '*'
                },
                headers: {
                    'x-rapidapi-key': process.env.JUDGE0_KEY,
                    'x-rapidapi-host': 'judge0-ce.p.rapidapi.com'
                }
            });
            const submissions = response.data?.submissions || [];

            if (
                submissions.length === tokensChunk.length &&
                submissions.every((submission) => Number(submission?.status_id ?? submission?.status?.id ?? 0) > 2)
            ) {
                return submissions.map((submission) => ({
                    ...submission,
                    status_id: Number(submission?.status_id ?? submission?.status?.id ?? 0),
                    stdout: fromBase64(submission.stdout),
                    stderr: fromBase64(submission.stderr),
                    compile_output: fromBase64(submission.compile_output),
                    message: fromBase64(submission.message)
                }));
            }
        } catch (error) {
            if (error.response?.status === 429) {
                attempts++;
                await waiting(1500);
                continue;
            }
            console.error('Token fetch error:', error.response?.data || error.message);
            throw error;
        }

        attempts++;
        await waiting(1000);
    }

    throw new Error('Test execution timeout - results not obtained within 45 seconds');
};

const submitToken = async (resultToken) => {
    const validTokens = Array.isArray(resultToken) ? resultToken.filter(Boolean) : [];
    if (validTokens.length === 0) {
        throw new Error('submitToken: no tokens provided');
    }

    const tokenChunks = chunkArray(validTokens, JUDGE0_BATCH_SIZE);
    const results = [];
    for (const chunk of tokenChunks) {
        const chunkResults = await fetchBatchTokens(chunk);
        results.push(...chunkResults);
    }
    return results;
};

module.exports = { getLanguageById, submitBatch, submitToken };


