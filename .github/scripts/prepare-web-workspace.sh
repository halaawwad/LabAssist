#!/usr/bin/env bash
set -euo pipefail

# Keep repository-relative shared imports valid without installing other apps.
role="${1:?Usage: prepare-web-workspace.sh student|supervisor|workshop}"
case "$role" in
  student|supervisor|workshop) ;;
  *) echo "Unsupported standalone web role: $role" >&2; exit 1 ;;
esac

target="${RUNNER_TEMP:?RUNNER_TEMP must be set}/labassist-$role"
app="$target/frontend/$role"
mkdir -p "$app" "$target/shared"
cp -a "frontend/$role/." "$app/"
# Copy all shared hooks and contracts, plus the workshop viewer's concrete dependencies.
cp -a shared/. "$target/shared/"

# The shared map viewer imports the realistic Workshop floor and its assets.
if [ "$role" != workshop ]; then
  mkdir -p "$target/frontend/workshop/src/"{api,assets,components}
  cp frontend/workshop/src/api/workshopTables.ts "$target/frontend/workshop/src/api/"
  cp frontend/workshop/src/components/{LiveWorkshopFloor,LiveTableDetails,TableFurniture}.tsx "$target/frontend/workshop/src/components/"
  cp frontend/workshop/src/components/tableSeating.ts "$target/frontend/workshop/src/components/"
  cp frontend/workshop/src/assets/{workshop-room-clean,workshop-table-rect,workshop-table-round}.png "$target/frontend/workshop/src/assets/"
fi

# The editable workshop preview reuses these pure placement rules in-browser.
# Copy only their dependency-free modules; no backend service or secrets.
if [ "$role" = workshop ]; then
  mkdir -p "$target/backend/api/src/workshop-tables"
  cp backend/api/src/workshop-tables/{manual-placement,table-layout}.ts "$target/backend/api/src/workshop-tables/"
fi

# The student lab and shared build plan reuse the backend's dependency-free catalog geometry
# modules; its tests replay the backend fixtures and curated component models.
if [ "$role" = student ]; then
  mkdir -p "$target/backend/api/src" "$target/backend/api/test" "$target/backend/api/assets"
  cp -a backend/api/src/{generated-catalog,suggest,component-assets,circuit-advisory} "$target/backend/api/src/"
  cp -a backend/api/test/fixtures "$target/backend/api/test/"
  cp -a backend/api/shared-data "$target/backend/api/"
  mkdir -p "$target/docs/acceptance/wiring-hybrid-v18"
  cp docs/acceptance/wiring-hybrid-v18/reviewed-learning-release.json "$target/docs/acceptance/wiring-hybrid-v18/"
  cp -a backend/api/assets/component-models "$target/backend/api/assets/"
fi

# The shared login keeps the student illustration and department preview link.
if [ "$role" != student ]; then
  mkdir -p "$target/frontend/student/src/assets" "$target/frontend/student/src/lib"
  cp frontend/student/src/assets/login-workshop-backlight-sage.png "$target/frontend/student/src/assets/"
  cp frontend/student/src/lib/departmentUrl.ts "$target/frontend/student/src/lib/"
fi

# Supervisor views and downloads reuse the original student PDF and slide engines.
if [ "$role" = supervisor ]; then
  mkdir -p "$target/frontend/student/src/components" "$target/frontend/student/src/lib" "$target/frontend/student/src/assets"
  cp -a frontend/student/src/lib/. "$target/frontend/student/src/lib/"
  cp frontend/student/src/components/PresentationCanvas.tsx "$target/frontend/student/src/components/"
  cp frontend/student/src/assets/report-page-background.jpg "$target/frontend/student/src/assets/"
fi

# Shared React modules use the same locked React/lucide installation as the app.
# The link can be created before the install and remains valid after npm ci.
ln -s "$app/node_modules" "$target/node_modules"
echo "${role^^}_CHECK_DIR=$app" >> "${GITHUB_ENV:?GITHUB_ENV must be set}"
