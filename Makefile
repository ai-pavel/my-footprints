PORT ?= 8000
BUILD ?= Local build

.PHONY: serve test site icons

serve:
	python3 -m http.server $(PORT)

test:
	node --test tests/map.test.mjs

# The GitHub Pages site in _site/. sw.js precaches every file of it but the
# social preview, under a cache named after a hash of those files.
site:
	rm -rf _site
	mkdir -p _site/assets
	cp assets/social-preview.png _site/assets/
	cp -r src data manifest.webmanifest _site/
	sed "s/Local build/$(BUILD)/" index.html > _site/index.html
	cd _site && files=$$(find index.html manifest.webmanifest src data -type f ! -name .DS_Store | LC_ALL=C sort) && \
	id=$$(cat $$files | shasum -a 256 | cut -c1-12) && \
	sed -e "s/@BUILD_ID@/$$id/" -e "s|/\*@FILES@\*/|$$(printf ",'%s'" $$files)|" ../sw.js > sw.js && \
	echo "_site/ ($$(du -sh . | cut -f1)); sw.js precaches $$(echo $$files | wc -w | tr -d ' ') files"

# Renders the app icons from src/app-icons/icon.svg with headless Chrome.
CHROME ?= /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
icons:
	@tmp=$$(mktemp -d) && \
	printf '<body style="margin:0"><img src="file://%s/src/app-icons/icon.svg" width=512 height=512>' "$$PWD" > $$tmp/r.html && \
	"$(CHROME)" --headless=new --disable-gpu --hide-scrollbars --window-size=512,512 --screenshot=$$tmp/i.png "file://$$tmp/r.html" 2>/dev/null && \
	magick $$tmp/i.png -strip src/app-icons/icon-512.png && \
	for n in 192 180; do magick $$tmp/i.png -resize $${n}x$${n} -strip src/app-icons/icon-$$n.png; done; \
	echo "icons rendered (scratch files in $$tmp)"
