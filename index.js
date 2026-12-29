import {promisify} from 'node:util';
import process from 'node:process';
import {execFile} from 'node:child_process';
import * as core from '@actions/core';
import dailyVersion from 'daily-version';

const exec = promisify(execFile);

async function getGitConfig(key) {
	try {
		const {stdout} = await exec('git', ['config', key]);
		return stdout.trim();
	} catch {
		return '';
	}
}

async function init() {
	// Use ENV if it's a `push.tag` event
	if (process.env.GITHUB_REF.startsWith('refs/tags/')) {
		const pushedTag = process.env.GITHUB_REF.replace('refs/tags/', '');
		core.setOutput('version', process.env.GITHUB_REF.replace('refs/tags/', ''));
		core.info(`Run triggered by tag \`${pushedTag}\`. No new tags will be created by \`daily-version-action\`.`);
		return;
	}

	// Look for tags on the current commit
	await exec('git', [
		'fetch',
		'--depth=1',
		'origin',
		'refs/tags/*:refs/tags/*',
	]).catch(() => undefined); // It might be a new repo #18
	const {stdout: tagsOnHead} = await exec('git', [
		'tag',
		'-l',
		'--points-at',
		'HEAD',
	]);
	if (tagsOnHead) {
		const [mostRecentTag] = tagsOnHead.split('\n'); // `stdout` may contain multiple tags
		core.setOutput('version', mostRecentTag);
		core.info(`No new commits since the last tag (${mostRecentTag}). No new tags will be created by \`daily-version-action\`.`);
		return;
	}

	// A new tag must be created
	const customVersion = core.getInput('custom-version');
	const version = customVersion || dailyVersion(core.getInput('prefix'));

	core.info(`HEAD isn’t tagged. \`daily-version-action\` will create \`${version}\``);

	core.setOutput('version', version);
	core.exportVariable('DAILY_VERSION', version);

	// Ensure that the git user is set for this tag without persisting it in git config
	const email = process.env.GIT_COMMITTER_EMAIL?.trim()
		|| process.env.EMAIL?.trim()
		|| await getGitConfig('user.email');
	const name = process.env.GIT_COMMITTER_NAME?.trim()
		|| await getGitConfig('user.name');
	const gitUserArgs = [
		...(email ? [] : ['-c', 'user.email=actions@users.noreply.github.com']),
		...(name ? [] : ['-c', 'user.name=daily-version-action']),
	];

	// Create tag and push it
	await exec('git', [...gitUserArgs, 'tag', version, '-m', version]);
	await exec('git', ['push', 'origin', version]);
	core.setOutput('created', 'yes');
	core.exportVariable('DAILY_VERSION_CREATED', 'yes');
}

// eslint-disable-next-line unicorn/prefer-top-level-await -- ncc support?
init().catch(error => {
	core.setFailed(error.name + ' ' + error.message);
});
