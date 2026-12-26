import api from '../client';

class JobFinderAPI {
  /** Jobs from employers whose own job boards a browser cannot read. Checked by `parseFeed`. */
  findJobs = async (params: URLSearchParams): Promise<unknown> =>
    (await api.get('/job-finder/jobs', { params, timeout: 45_000 })).data;
}

export const jobFinderAPI = new JobFinderAPI();
