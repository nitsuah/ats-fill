import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { fillForm } from '../lib/form-filler.js';
import { fillForm as fillContentModuleForm } from '../content/form-filler.js';

function setupDom(html) {
  const dom = new JSDOM(html, { url: 'https://example.com/job' });
  // Set up globals for lib/form-filler.js which expects them
  const g = globalThis;
  g.window = dom.window;
  g.document = dom.window.document;
  g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  g.Event = dom.window.Event;
  g.CSS = dom.window.CSS || {
    escape: (value) => String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"'),
  };
  // jsdom has no innerText; define it as a getter returning textContent
  Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', {
    get() { return this.textContent; },
    configurable: true,
  });
  return dom;
}

test('getFieldContextText: short section with two inputs - unrelated field stays empty', () => {
  const dom = setupDom(`
    <form>
      <section>
        <label for="firstName">First name</label>
        <input id="firstName" name="first_name" />
        <label for="prime">Favourite prime number</label>
        <input id="prime" name="prime_number" />
      </section>
    </form>
  `);

  const answers = { first_name: 'John' };
  const fieldMap = { 'first name': 'first_name' };
  fillForm(answers, fieldMap, { highlight: false });

  assert.equal(dom.window.document.getElementById('firstName').value, 'John', 'First name field should be filled');
  assert.equal(dom.window.document.getElementById('prime').value, '', 'Unrelated field should stay empty');
  dom.window.close();
});

test('getFieldContextText: single input whose wrapper text is its only label still gets filled', () => {
  const dom = setupDom(`
    <form>
      <div class="field-wrapper">
        <span>Nickname</span>
        <input id="q1" name="question_1" />
      </div>
    </form>
  `);

  const answers = { nickname: 'Sammy' };
  const fieldMap = { nickname: 'nickname' };
  fillForm(answers, fieldMap, { highlight: false });

  assert.equal(dom.window.document.getElementById('q1').value, 'Sammy', 'Single input should be filled');
  dom.window.close();
});

test('getFieldContextText: radio group inside fieldset with legend still matches', () => {
  const dom = setupDom(`
    <form>
      <fieldset>
        <legend>Will you require sponsorship?</legend>
        <input type="radio" name="question_42" id="q42-yes" value="yes" />
        <label for="q42-yes">Yes</label>
        <input type="radio" name="question_42" id="q42-no" value="no" />
        <label for="q42-no">No</label>
      </fieldset>
    </form>
  `);

  const answers = { sponsorship: 'no' };
  const fieldMap = { sponsorship: 'sponsorship' };
  fillForm(answers, fieldMap, { highlight: false });

  assert.equal(dom.window.document.getElementById('q42-no').checked, true, 'Radio "No" should be selected');
  assert.equal(dom.window.document.getElementById('q42-yes').checked, false, 'Radio "Yes" should not be selected');
  dom.window.close();
});

// Also test the content/form-filler.js module
test('content/form-filler.js: short section with two inputs - unrelated field stays empty', () => {
  const dom = setupDom(`
    <form>
      <section>
        <label for="firstName">First name</label>
        <input id="firstName" name="first_name" />
        <label for="prime">Favourite prime number</label>
        <input id="prime" name="prime_number" />
      </section>
    </form>
  `);

  const answers = { first_name: 'John' };
  const fieldMap = { 'first name': 'first_name' };
  fillContentModuleForm(answers, fieldMap, { highlight: false });

  assert.equal(dom.window.document.getElementById('firstName').value, 'John', 'First name field should be filled');
  assert.equal(dom.window.document.getElementById('prime').value, '', 'Unrelated field should stay empty');
  dom.window.close();
});

test('content/form-filler.js: single input whose wrapper text is its only label still gets filled', () => {
  const dom = setupDom(`
    <form>
      <div class="field-wrapper">
        <span>Nickname</span>
        <input id="q1" name="question_1" />
      </div>
    </form>
  `);

  const answers = { nickname: 'Sammy' };
  const fieldMap = { nickname: 'nickname' };
  fillContentModuleForm(answers, fieldMap, { highlight: false });

  assert.equal(dom.window.document.getElementById('q1').value, 'Sammy', 'Single input should be filled');
  dom.window.close();
});

test('content/form-filler.js: radio group inside fieldset with legend still matches', () => {
  const dom = setupDom(`
    <form>
      <fieldset>
        <legend>Will you require sponsorship?</legend>
        <input type="radio" name="question_42" id="q42-yes" value="yes" />
        <label for="q42-yes">Yes</label>
        <input type="radio" name="question_42" id="q42-no" value="no" />
        <label for="q42-no">No</label>
      </fieldset>
    </form>
  `);

  const answers = { sponsorship: 'no' };
  const fieldMap = { sponsorship: 'sponsorship' };
  fillContentModuleForm(answers, fieldMap, { highlight: false });

  assert.equal(dom.window.document.getElementById('q42-no').checked, true, 'Radio "No" should be selected');
  assert.equal(dom.window.document.getElementById('q42-yes').checked, false, 'Radio "Yes" should not be selected');
  dom.window.close();
});

for (const [label, fill] of [['lib', fillForm], ['content', fillContentModuleForm]]) {
  test(`${label}: radio group with a follow-up input still matches on its legend`, () => {
    const dom = setupDom(`
      <form>
        <fieldset>
          <legend>Will you require sponsorship?</legend>
          <input type="radio" name="question_42" id="q42-yes" value="yes" />
          <label for="q42-yes">Yes</label>
          <input type="radio" name="question_42" id="q42-no" value="no" />
          <label for="q42-no">No</label>
          <input id="q43" name="question_43" />
        </fieldset>
      </form>
    `);

    fill({ sponsorship: 'no' }, { sponsorship: 'sponsorship' }, { highlight: false });

    assert.equal(dom.window.document.getElementById('q42-no').checked, true, 'Radio "No" should be selected');
    assert.equal(dom.window.document.getElementById('q43').value, '', 'Follow-up input should stay empty');
    dom.window.close();
  });
}
