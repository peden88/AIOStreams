import {t} from '@lingui/core/macro';
import type {LibraryStatus} from './personal-library';
export function statusLabel(status:LibraryStatus){
  return ({planned:t`Plan to watch`,watching:t`Watching`,completed:t`Completed`,'on-hold':t`On hold`,dropped:t`Dropped`})[status];
}
