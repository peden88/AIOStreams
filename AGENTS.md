# Staging rollback rule

Every staging modification must support image-only rollback, without requiring database conversion, configuration changes or manual cleanup.

Keep persistent formats, caches, secrets, mount paths, environment requirements and API fallbacks compatible with the pinned upstream baseline. Check upstream migrations before rebasing. Test the baseline, staging, then the same baseline on a disposable copy of the same data. Record the exact digests and results before recommending deployment. Block incompatible changes. Keep staging publication separate from production and app updater workflows.
