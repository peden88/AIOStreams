import { mergeDiscovery } from './library-v425';
const scope = self as unknown as Worker;
scope.onmessage = ({data}: MessageEvent<Parameters<typeof mergeDiscovery>>) => {
  scope.postMessage(mergeDiscovery(...data));
};
