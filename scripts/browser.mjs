import { chromium } from "playwright-core";
export const launch = () =>
	chromium.launch({
		executablePath:
			process.env.CHROMIUM_BIN ||
			(process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined),
		headless: true,
		args: ["--enable-webgl", "--disable-background-timer-throttling"],
	});
