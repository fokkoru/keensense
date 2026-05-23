.PHONY: build watch watch-firefox watch-edge watch-safari safari-xcode lint lint-fix format format-check install clean fix-all test test-watch

DIR := extension

install:
	cd $(DIR) && npm install

build:
	cd $(DIR) && npm run build

watch:
	cd $(DIR) && npm run watch

watch-firefox:
	cd $(DIR) && npm run watch:firefox

watch-edge:
	cd $(DIR) && npm run watch:edge

watch-safari:
	cd $(DIR) && npm run watch:safari

lint:
	cd $(DIR) && npm run lint
	$(DIR)/scripts/check-platform-invariants.sh

lint-fix:
	cd $(DIR) && npm run lint:fix

format:
	cd $(DIR) && npm run format

format-check:
	cd $(DIR) && npm run format:check

test:
	cd $(DIR) && npm test

test-watch:
	cd $(DIR) && npm run test:watch

fix-all:
	cd $(DIR) && npm run format && npm run lint:fix

SAFARI_BUNDLE_ID ?= com.example.keensense

safari-xcode:
	xcrun safari-web-extension-converter $(DIR)/dist/safari --macos-only --app-name "KeenSense" --bundle-identifier $(SAFARI_BUNDLE_ID) --no-open

clean:
	rm -rf $(DIR)/dist
