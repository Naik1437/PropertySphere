import {defineConfig} from '@playwright/test';
const executablePath=process.env.PW_CHROMIUM_PATH;
export default defineConfig({testDir:'./app',testMatch:'browser.spec.ts',use:{launchOptions:executablePath?{executablePath}:undefined}});
