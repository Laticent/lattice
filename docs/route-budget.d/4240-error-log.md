studio: +18

The error log's Copy log (#4240) lives in `lib/error-log.ts`, which only the lazy Settings sheet loads, so the boot
bundle carries none of its code. The +18 is the recorder (`crash-sentinel.ts`) keeping the four names that module
imports from it (`SESSION_PREFIX`, `isSessionRecord`, `liveSession`, `elapsedLabel`) as cross-chunk exports. Copying
them into `error-log.ts` instead would save the bytes by duplicating the record check.
