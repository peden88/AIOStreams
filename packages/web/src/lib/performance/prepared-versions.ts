import { versionText } from '@/lib/versions';
import { memoByIdentity } from './filter-index';

// A version refresh replaces changed source objects. No playback session,
// query, result list or callbacks are retained by the index.
export const preparedVersion = memoByIdentity(versionText);
