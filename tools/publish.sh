#!/bin/zsh
# Publish the site to GitHub Pages: copies the site files into deploy/ (the git clone of omarharab2007-design/bjj-shots),
# commits and pushes. Pages redeploys in about a minute.
#   tools/publish.sh "Add AJP Abu Dhabi gallery"
# Once the Instagram sync runs (.github/workflows/instagram.yml), GitHub owns data/highlights.json, data/instagram.json
# and media/ig/ (the Drive sync owns data/highlights.json and media/drive/, and the Drive gallery sync data/gallery.json and media/gallery/):
# this script pulls them down into the local copy first and never overwrites them.
set -e
cd "${0:A:h}/.."
MSG="${1:-Update site}"
[[ -d deploy/.git ]] || { echo "deploy/ is not a git clone. See GUIDE.md."; exit 1; }
git -C deploy pull -q --rebase
SYNCED=()
if grep -q '"source": "instagram"' deploy/data/highlights.json 2>/dev/null; then
  SYNCED=(--exclude 'data/highlights.json' --exclude 'data/instagram.json' --exclude 'media/ig')
  mkdir -p media/ig
  cp deploy/data/highlights.json deploy/data/instagram.json data/
  mkdir -p deploy/media/ig; rsync -a --delete deploy/media/ig/ media/ig/
  echo "Pulled the latest Instagram sync into the local copy."
elif grep -q '"source": "drive"' deploy/data/highlights.json 2>/dev/null; then
  # the Drive sync (.github/workflows/drive.yml) owns the highlights list and media/drive/
  SYNCED=(--exclude 'data/highlights.json' --exclude 'media/drive')
  mkdir -p media/drive
  cp deploy/data/highlights.json data/
  mkdir -p deploy/media/drive; rsync -a --delete deploy/media/drive/ media/drive/
  echo "Pulled the latest Drive sync into the local copy."
fi
if grep -q '"source": "drive"' deploy/data/gallery.json 2>/dev/null; then
  # the Drive gallery sync (tools/drive-gallery.mjs) owns the photo gallery: add photos in Drive, not with add-event.mjs
  SYNCED+=(--exclude 'data/gallery.json' --exclude 'media/gallery')
  mkdir -p media/gallery
  cp deploy/data/gallery.json data/
  mkdir -p deploy/media/gallery; rsync -a --delete deploy/media/gallery/ media/gallery/
  echo "Pulled the latest Drive gallery into the local copy."
fi
if [[ -f deploy/data/hero.json ]]; then
  # the client changed the home video from Drive (tools/drive-hero.mjs): GitHub owns the hero files now
  SYNCED+=(--exclude 'data/hero.json' --exclude 'media/hero-wide.mp4' --exclude 'media/hero-tall.mp4' --exclude 'media/hero-wide.jpg' --exclude 'media/hero-tall.jpg')
  cp deploy/data/hero.json data/
  cp deploy/media/hero-wide.mp4 deploy/media/hero-tall.mp4 deploy/media/hero-wide.jpg deploy/media/hero-tall.jpg media/
  echo "Pulled the client's home video from Drive into the local copy."
fi
if [[ -f deploy/data/events.json ]]; then
  # the Events sync (.github/workflows/events.yml, tools/events-sync.mjs) owns data/events.json
  SYNCED+=(--exclude 'data/events.json')
  cp deploy/data/events.json data/
fi
rsync -a --delete \
  --exclude '.git' --exclude '.nojekyll' \
  --exclude 'deploy' --exclude 'raw' --exclude 'urls.txt' --exclude 'encode.sh' \
  --exclude 'tools/originals' --exclude 'GUIDE.md' --exclude '.github' --exclude '*.pdf' --exclude '.DS_Store' "${SYNCED[@]}" \
  ./ deploy/
cd deploy
git add -A
if git diff --cached --quiet; then echo "Nothing changed."; exit 0; fi
git commit -q -m "$MSG"
git push -q
echo "Pushed: $MSG"
echo "Live in ~1 min: https://omarharab2007-design.github.io/bjj-shots/"
