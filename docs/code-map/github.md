# Code map: .github

[Back to the list](README.md)

### [.github/workflows/ci.yml](../../.github/workflows/ci.yml)

Automatic checks that run on GitHub whenever someone changes the status site's code. They catch mistakes early. They only check and build the site; they do not publish it.

### [.github/workflows/monitor-backup.yml](../../.github/workflows/monitor-backup.yml)

A safety net for the status page: it starts the service checks if they have not run recently. The platform's backend normally starts the checks, so this matters only when that and the other backup have both failed.

### [.github/workflows/monitor.yml](../../.github/workflows/monitor.yml)

The job that checks every Furries PH service and publishes the results that status.furries.ph shows. The results go to their own branch, so the status page gets fresh data without being rebuilt.
