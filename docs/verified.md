# Homebridge Verified rules

This plugin is [verified by Homebridge](https://github.com/homebridge/plugins/wiki/Verified-Plugins). The Homebridge team reviewed an earlier version. This page is our own check of version 3 against the current rules, which were last updated on 2026-11-01.

**Result: version 3 passes all 12 rules.** Checked on 2026-12-23 with 3.0.0-beta.7 and the fix for rule 6 that came after it. All tests used [simulated receivers](../test/fake-denon/fake_denon.py), as the [test report](test-report.md) explains.

| | Rule | Result | How this plugin follows it |
| --- | --- | --- | --- |
| | **General** | | |
| 1 | The plugin is a dynamic platform. | ✅ Passed | [index.ts](../src/index.ts) registers the platform, and [platform.ts](../src/platform.ts) restores the saved accessories. |
| 2 | It does not offer the same as, or less than, another verified plugin. | ✅ Passed | Homebridge verified this plugin, and also lists [homebridge-denon-tv](https://github.com/grzegorz914/homebridge-denon-tv) for the same receivers. This plugin has Telnet control and HEOS music control, which the README of the other one does not mention. For HEOS speakers without a receiver, [homebridge-heos-multiroom-audio](https://github.com/tplnet/homebridge-heos-multiroom-audio) is also verified and offers more, with each speaker as a TV; this plugin only adds a volume control, a play/pause switch and switches for HEOS Favorites, and has not been tested with a real speaker. |
| | **Repository** | | |
| 3 | It is on npm, and the source is on GitHub with issues enabled. | ✅ Passed | See [npm](https://www.npmjs.com/package/homebridge-denon-heos) and the [issues](https://github.com/Martvvliet/homebridge-denon-heos/issues). |
| 4 | Every new version has a GitHub release with notes. | ✅ Passed | See the [releases](https://github.com/Martvvliet/homebridge-denon-heos/releases). The notes come from the [changelog](../Changelog.md). |
| | **Environment** | | |
| 5 | It runs on Node.js 22, 24 and 26. | ✅ Passed | All unit tests passed on the three versions. [GitHub Actions](../.github/workflows/build.yml) repeats them after every change. |
| 6 | It installs, and does not start unless it is configured. | ✅ Passed | It installed in Homebridge 2 on the three Node.js versions. Without a receiver it only writes a message to the log, and leaves the network alone. |
| 7 | No post-install scripts that change the system. | ✅ Passed | [package.json](../package.json) has no install script, and neither do the packages that the plugin needs. |
| 8 | No terminal or special startup parameters, also not for the first setup. | ✅ Passed | Everything is set up in the settings screen. |
| | **Code** | | |
| 9 | It has the Homebridge settings screen. | ✅ Passed | See [below](#the-settings-screen). |
| 10 | No analytics, and nothing that tracks the user. | ✅ Passed | The plugin only contacts devices on your own network. |
| 11 | Files are only written in the storage folder of Homebridge. | ✅ Passed | Names that you change in the Home app are saved in the folder `homebridge-denon-heos` there, by [names.ts](../src/accessories/names.ts). |
| 12 | It catches and logs its own errors. | ✅ Passed | The [robustness tests](../test/robustness.test.js) try mistakes in the config, broken answers and lost connections. Homebridge keeps running, and HomeKit always gets an answer. |

## The settings screen

The plugin has its own settings screen, which reads the inputs and zones from your receiver. Homebridge allows this and offers [a toolkit](https://github.com/homebridge/plugin-ui-utils) for it. The screen follows the documentation of that toolkit:

- `customUi` is on in [config.schema.json](../config.schema.json), which still describes all settings of version 3.
- The page and its server part are in the folder [homebridge-ui](../homebridge-ui).
- The page loads nothing from the internet.
- Settings are only saved when you press Save.
- Names that come from a receiver are shown as plain text, so they can not run code in the page.

## For every new version

1. Read the [current rules](https://github.com/homebridge/plugins/wiki/Verified-Plugins#current-requirements), as they change now and then.
2. Run the [tests](../test/README.md).
3. Add the version to the [changelog](../Changelog.md).
4. Publish it on npm, and create a GitHub release with those notes. This is also needed for a beta version.
5. Update this page if a rule or an answer has changed.
