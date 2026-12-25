import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { sendFillFormToVerifiedTab } from '../content/frame-guard.js';

// Mock the chrome.tabs.sendMessage function
const sendMessageMock = () => {};
const originalSendMessage = global.chrome?.runtime?.sendMessage;
global.chrome = {
  runtime: {
    sendMessage: sendMessageMock,
  },
};

// Restore the original sendMessage after tests
afterEach(() => {
  global.chrome = {
    runtime: {
      sendMessage: originalSendMessage,
    },
  };
});

describe('sendFillFormToVerifiedTab', () => {
  test('should exist', () => {
    assert.ok(sendFillFormToVerifiedTab, 'sendFillFormToVerifiedTab function should exist');
  });

  test('should call chrome.tabs.sendMessage with documentId when document is present', () => {
    const mockTabId = 123;
    const mockDocumentId = 'doc-123';
    const mockMessage = { type: 'FILL_FORM', expectedUrl: 'https://example.com', frameSrcs: [] };

    // Mock the frame-guard's internal functions
    const originalGetFillableInputs = require('../content/frame-guard.js').getFillableInputs;
    const originalIsTopFrame = require('../content/frame-guard.js').IS_TOP_FRAME;
    const originalPageEmbedsAtsFrame = require('../content/frame-guard.js').pageEmbedsAtsFrame;

    // Make getFillableInputs return something to pass the guard
    require('../content/frame-guard.js').getFillableInputs = () => [{ name: 'test' }];
    // Mock IS_TOP_FRAME to true
    require('../content/frame-guard.js').IS_TOP_FRAME = () => true;
    // Mock pageEmbedsAtsFrame to false
    require('../content/frame-guard.js').pageEmbedsAtsFrame = () => false;

    sendFillFormToVerifiedTab(mockTabId, mockMessage);

    // Verify that chrome.tabs.sendMessage was called with the correct arguments
    assert.strictEqual(sendMessageMock.mock.calls[0][0], mockTabId);
    assert.strictEqual(sendMessageMock.mock.calls[0][1], mockMessage);
    assert.strictEqual(sendMessageMock.mock.calls[0][2], { documentId: mockDocumentId });
  });

  test('should return clear error when document is missing', () => {
    const mockTabId = 123;
    const mockMessage = { type: 'FILL_FORM', expectedUrl: 'https://example.com', frameSrcs: [] };

    // Mock the frame-guard's internal functions to simulate document being gone
    const originalGetFillableInputs = require('../content/frame-guard.js').getFillableInputs;
    const originalIsTopFrame = require('../content/frame-guard.js').IS_TOP_FRAME;
    const originalPageEmbedsAtsFrame = require('../content/frame-guard.js').pageEmbedsAtsFrame;

    // Make getFillableInputs return something to pass the guard
    require('../content/frame-guard.js').getFillableInputs = () => [{ name: 'test' }];
    // Mock IS_TOP_FRAME to true
    require('../content/frame-guard.js').IS_TOP_FRAME = () => true;
    // Mock pageEmbedsAtsFrame to false
    require('../content/frame-guard.js').pageEmbedsAtsFrame = () => false;

    // Mock sendMessage to throw an error when document is missing
    sendMessageMock.mockImplementationOnce(() => {
      throw new Error('page changed, try again');
    });

    // Call the function and catch the error
    try {
      sendFillFormToVerifiedTab(mockTabId, mockMessage);
      assert.fail('Expected an error to be thrown');
    } catch (error) {
      assert.strictEqual(error.message, 'page changed, try again');
    }
  });
});