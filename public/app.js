// --- App State ---
const state = {
  currentTab: 'dashboard',
  authStatus: 'checking',
  stats: null,
  rules: [],
  explorer: {
    emails: [],
    page: 1,
    pages: 0,
    total: 0,
    selected: new Set()
  }
};

// --- DOM Cache ---
const DOM = {
  // Tabs
  navLinks: document.querySelectorAll('.nav-item'),
  tabPanes: document.querySelectorAll('.tab-pane'),
  pageTitle: document.getElementById('page-title'),
  authIndicator: document.getElementById('auth-indicator'),
  
  // Auth Overlay
  authOverlay: document.getElementById('auth-overlay'),
  authInstructions: document.getElementById('auth-setup-instructions'),
  authLink: document.getElementById('auth-link'),
  authLoading: document.getElementById('auth-loading'),

  // Sync
  syncBtn: document.getElementById('sync-btn'),
  syncBtnText: document.getElementById('sync-btn-text'),
  syncBtnSpinner: document.getElementById('sync-btn-spinner'),
  syncLastTime: document.getElementById('sync-last-time'),
  syncOverlay: document.getElementById('sync-overlay'),
  syncProgressMsg: document.getElementById('sync-progress-msg'),
  syncProgressBar: document.getElementById('sync-progress-bar'),
  syncProgressCount: document.getElementById('sync-progress-count'),
  syncProgressPercent: document.getElementById('sync-progress-percent'),

  // Stats Dashboard
  statTotal: document.getElementById('stat-total-emails'),
  statUnread: document.getElementById('stat-unread-emails'),
  statSize: document.getElementById('stat-cache-size'),
  topSendersList: document.getElementById('top-senders-list'),
  categoryChartList: document.getElementById('category-chart-list'),

  // Explorer Tab
  searchVal: document.getElementById('explorer-search'),
  catVal: document.getElementById('explorer-category'),
  statusVal: document.getElementById('explorer-status'),
  sortByVal: document.getElementById('explorer-sort-by'),
  sortOrderVal: document.getElementById('explorer-sort-order'),
  emailListBody: document.getElementById('email-list-body'),
  selectAllEmails: document.getElementById('select-all-emails'),
  explorerActionBar: document.getElementById('explorer-action-bar'),
  selectedCount: document.getElementById('selected-count'),
  batchReadBtn: document.getElementById('batch-read-btn'),
  batchArchiveBtn: document.getElementById('batch-archive-btn'),
  batchDeleteBtn: document.getElementById('batch-delete-btn'),
  paginationInfo: document.getElementById('pagination-info'),
  pagPrev: document.getElementById('pag-prev'),
  pagNext: document.getElementById('pag-next'),

  // Rules Tab
  ruleForm: document.getElementById('rule-form'),
  ruleName: document.getElementById('rule-name'),
  ruleField: document.getElementById('rule-field'),
  ruleOperator: document.getElementById('rule-operator'),
  ruleValue: document.getElementById('rule-value'),
  ruleAction: document.getElementById('rule-action'),
  ruleDryRunBtn: document.getElementById('rule-dryrun-btn'),
  activeRulesList: document.getElementById('active-rules-list'),
  runAllRulesBtn: document.getElementById('run-all-rules-btn'),
  ruleValueContainer: document.getElementById('rule-value-container'),

  // Dry Run Modal
  dryrunModal: document.getElementById('dryrun-modal'),
  dryrunModalTitle: document.getElementById('dryrun-modal-title'),
  dryrunMatchCount: document.getElementById('dryrun-match-count'),
  dryrunSampleBody: document.getElementById('dryrun-sample-body'),
  closeDryrunBtn: document.getElementById('close-dryrun-btn'),

  // Email Detail Modal
  emailDetailModal: document.getElementById('email-detail-modal'),
  detailSubject: document.getElementById('detail-subject'),
  detailFrom: document.getElementById('detail-from'),
  detailDate: document.getElementById('detail-date'),
  detailCategory: document.getElementById('detail-category'),
  detailLabels: document.getElementById('detail-labels'),
  detailSnippet: document.getElementById('detail-snippet'),
  detailDeleteBtn: document.getElementById('detail-delete-btn'),
  closeDetailBtn: document.getElementById('close-detail-btn'),

  // Settings Tab
  settingsAuthStatus: document.getElementById('settings-auth-status'),
  clearDbBtn: document.getElementById('clear-db-btn')
};

// --- Initialization ---
document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  checkAuthStatus();
  setupSync();
  setupExplorer();
  setupRules();
  setupSettings();
  setupModals();
});

// --- Tab Controller ---
function initTabs() {
  DOM.navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetTab = link.dataset.tab;
      
      // Update UI active states
      DOM.navLinks.forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      
      DOM.tabPanes.forEach(pane => {
        if (pane.id === `tab-${targetTab}`) {
          pane.classList.add('active');
        } else {
          pane.classList.remove('active');
        }
      });

      state.currentTab = targetTab;
      DOM.pageTitle.textContent = link.querySelector('span').textContent;

      // On tab focus, refresh relevant data
      if (targetTab === 'dashboard') {
        loadStats();
      } else if (targetTab === 'explorer') {
        loadEmails();
      } else if (targetTab === 'rules') {
        loadRules();
      }
    });
  });
}

// --- OAuth Authorization & Connection Status ---
async function checkAuthStatus() {
  try {
    const res = await fetch('/api/auth/status');
    const data = await res.json();
    
    if (data.status === 'authorized') {
      state.authStatus = 'authorized';
      DOM.authIndicator.textContent = 'Gmail Connected';
      DOM.authIndicator.className = 'auth-pill status-authorized';
      DOM.authOverlay.classList.add('hide');
      DOM.settingsAuthStatus.textContent = 'Connected (Gmail API)';
      DOM.settingsAuthStatus.className = 'status-badge status-authorized';
      
      // Initial data load
      loadStats();
    } else if (data.status === 'unauthorized') {
      state.authStatus = 'unauthorized';
      DOM.authIndicator.textContent = 'Authentication Required';
      DOM.authIndicator.className = 'auth-pill status-unauthorized';
      DOM.settingsAuthStatus.textContent = 'Disconnected';
      DOM.settingsAuthStatus.className = 'status-badge status-unauthorized';
      
      // Setup authorize button
      DOM.authOverlay.classList.remove('hide');
      DOM.authLoading.classList.add('hide');
      DOM.authInstructions.classList.add('hide');
      DOM.authLink.href = data.authUrl;
      DOM.authLink.classList.remove('hide');
    } else if (data.status === 'no_credentials') {
      state.authStatus = 'no_credentials';
      DOM.authIndicator.textContent = 'Setup Required';
      DOM.authIndicator.className = 'auth-pill status-unauthorized';
      
      // Show details on Google Console setup
      DOM.authOverlay.classList.remove('hide');
      DOM.authLoading.classList.add('hide');
      DOM.authLink.classList.add('hide');
      DOM.authInstructions.classList.remove('hide');
    }
  } catch (err) {
    console.error('Error checking auth status:', err);
    DOM.authIndicator.textContent = 'Server Disconnected';
    DOM.authIndicator.className = 'auth-pill status-unauthorized';
  }
}

// --- Sync Cache Process ---
function setupSync() {
  DOM.syncBtn.addEventListener('click', triggerSync);
}

function triggerSync() {
  if (state.authStatus !== 'authorized') {
    alert('Please authenticate with Gmail first.');
    return;
  }

  // Show Sync Overlay
  DOM.syncOverlay.classList.remove('hide');
  DOM.syncProgressBar.style.width = '0%';
  DOM.syncProgressCount.textContent = '0 / 0';
  DOM.syncProgressPercent.textContent = '0%';
  DOM.syncProgressMsg.textContent = 'Connecting to Gmail API...';

  // Open EventSource stream for sync progress
  const eventSource = new EventSource('/api/sync/stream');

  eventSource.onmessage = (event) => {
    const data = JSON.parse(event.data);
    
    if (data.status === 'fetching_list') {
      DOM.syncProgressMsg.textContent = data.message;
    } else if (data.status === 'syncing_emails') {
      DOM.syncProgressMsg.textContent = data.message;
      const pct = data.total > 0 ? Math.round((data.current / data.total) * 100) : 0;
      DOM.syncProgressBar.style.width = `${pct}%`;
      DOM.syncProgressCount.textContent = `${data.current} / ${data.total}`;
      DOM.syncProgressPercent.textContent = `${pct}%`;
    } else if (data.status === 'completed') {
      DOM.syncProgressMsg.textContent = 'Sync successful! Updating charts...';
      setTimeout(() => {
        DOM.syncOverlay.classList.add('hide');
        eventSource.close();
        
        // Refresh local cache time
        const now = new Date();
        DOM.syncLastTime.textContent = `Synced: ${now.toLocaleTimeString()}`;
        
        // Reload dashboard
        if (state.currentTab === 'dashboard') loadStats();
        else if (state.currentTab === 'explorer') loadEmails();
      }, 1000);
    } else if (data.status === 'error') {
      alert(`Sync failed: ${data.message}`);
      DOM.syncOverlay.classList.add('hide');
      eventSource.close();
    }
  };

  eventSource.onerror = (err) => {
    console.error('Sync Stream connection error:', err);
    DOM.syncOverlay.classList.add('hide');
    eventSource.close();
  };
}

// --- Dashboard Stats & Charts ---
async function loadStats() {
  try {
    const res = await fetch('/api/stats');
    const stats = await res.json();
    state.stats = stats;

    // Populate quick stat values
    DOM.statTotal.textContent = formatNumber(stats.total);
    DOM.statUnread.textContent = formatNumber(stats.unread);
    DOM.statSize.textContent = formatBytes(stats.totalSize);

    // Populate Top Senders
    DOM.topSendersList.innerHTML = '';
    if (stats.topSenders && stats.topSenders.length > 0) {
      stats.topSenders.forEach(row => {
        const tr = document.createElement('tr');
        
        const senderCell = document.createElement('td');
        senderCell.innerHTML = `<strong>${escapeHtml(row.sender)}</strong><span class="top-sender-email">${escapeHtml(row.sender_email)}</span>`;
        
        const countCell = document.createElement('td');
        countCell.className = 'text-right font-medium';
        countCell.textContent = row.count;
        
        const actionCell = document.createElement('td');
        actionCell.className = 'text-center';
        
        const filterBtn = document.createElement('button');
        filterBtn.className = 'btn btn-secondary btn-small';
        filterBtn.textContent = 'Filter Senders';
        filterBtn.onclick = () => {
          DOM.searchVal.value = row.sender_email;
          document.querySelector('[data-tab="explorer"]').click();
          loadEmails();
        };
        
        actionCell.appendChild(filterBtn);
        tr.appendChild(senderCell);
        tr.appendChild(countCell);
        tr.appendChild(actionCell);
        DOM.topSendersList.appendChild(tr);
      });
    } else {
      DOM.topSendersList.innerHTML = `<tr><td colspan="3" class="text-center text-muted pad-20">No data. Perform a sync.</td></tr>`;
    }

    // Populate Category Charts
    DOM.categoryChartList.innerHTML = '';
    const categories = ['PRIMARY', 'PROMOTIONS', 'UPDATES', 'SOCIAL', 'FORUMS'];
    const maxVal = Math.max(...categories.map(c => stats.categories[c] || 0), 1);

    categories.forEach(cat => {
      const count = stats.categories[cat] || 0;
      const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
      const widthPct = Math.round((count / maxVal) * 100);

      const div = document.createElement('div');
      div.className = 'category-bar-item';
      div.innerHTML = `
        <div class="category-label-row">
          <span class="category-name text-category">${cat.toLowerCase()}</span>
          <span class="category-count">${count} emails (${pct}%)</span>
        </div>
        <div class="category-bar-bg">
          <div class="category-bar-fill cat-${cat}" style="width: ${widthPct}%"></div>
        </div>
      `;
      DOM.categoryChartList.appendChild(div);
    });

  } catch (err) {
    console.error('Failed to load stats:', err);
  }
}

// --- Email Explorer ---
function setupExplorer() {
  // Add listeners for dropdown filter changes
  [DOM.catVal, DOM.statusVal, DOM.sortByVal, DOM.sortOrderVal].forEach(el => {
    el.addEventListener('change', () => {
      state.explorer.page = 1;
      loadEmails();
    });
  });

  // Debounced search keyup listener
  let searchTimeout;
  DOM.searchVal.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      state.explorer.page = 1;
      loadEmails();
    }, 400);
  });

  // Multi select check-box logic
  DOM.selectAllEmails.addEventListener('change', (e) => {
    const isChecked = e.target.checked;
    const rows = DOM.emailListBody.querySelectorAll('.email-row-checkbox');
    
    rows.forEach(checkbox => {
      checkbox.checked = isChecked;
      const id = checkbox.dataset.id;
      if (isChecked) {
        state.explorer.selected.add(id);
      } else {
        state.explorer.selected.delete(id);
      }
    });

    updateActionBar();
  });

  // Pagination buttons
  DOM.pagPrev.addEventListener('click', () => {
    if (state.explorer.page > 1) {
      state.explorer.page--;
      loadEmails();
    }
  });

  DOM.pagNext.addEventListener('click', () => {
    if (state.explorer.page < state.explorer.pages) {
      state.explorer.page++;
      loadEmails();
    }
  });

  // Batch actions
  DOM.batchReadBtn.addEventListener('click', () => runBatchAction('mark_read'));
  DOM.batchArchiveBtn.addEventListener('click', () => runBatchAction('archive'));
  DOM.batchDeleteBtn.addEventListener('click', () => runBatchAction('delete'));
}

async function loadEmails() {
  const queryParams = new URLSearchParams({
    page: state.explorer.page,
    limit: 50,
    search: DOM.searchVal.value,
    category: DOM.catVal.value,
    unread: DOM.statusVal.value,
    sortBy: DOM.sortByVal.value,
    sortOrder: DOM.sortOrderVal.value
  });

  try {
    const res = await fetch(`/api/emails?${queryParams.toString()}`);
    const data = await res.json();

    state.explorer.emails = data.emails;
    state.explorer.pages = data.pages;
    state.explorer.total = data.total;
    
    // Clear selection on page load
    state.explorer.selected.clear();
    DOM.selectAllEmails.checked = false;
    updateActionBar();

    // Render table rows
    renderEmailList();

    // Render Pagination
    DOM.paginationInfo.textContent = `Showing page ${data.page} of ${data.pages || 1} (Total: ${formatNumber(data.total)})`;
    DOM.pagPrev.disabled = data.page <= 1;
    DOM.pagNext.disabled = data.page >= data.pages;

  } catch (err) {
    console.error('Error loading emails list:', err);
  }
}

function renderEmailList() {
  DOM.emailListBody.innerHTML = '';

  if (state.explorer.emails.length === 0) {
    DOM.emailListBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted pad-40">No emails match the selected filters.</td></tr>`;
    return;
  }

  state.explorer.emails.forEach(email => {
    const isUnread = email.labels.includes('UNREAD');
    
    const tr = document.createElement('tr');
    tr.className = `email-row ${isUnread ? 'email-unread-row' : ''}`;
    tr.dataset.id = email.id;

    // Checkbox Cell
    const chCell = document.createElement('td');
    chCell.onclick = (e) => e.stopPropagation(); // Prevents details modal on checkbox click
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'email-row-checkbox';
    cb.dataset.id = email.id;
    cb.checked = state.explorer.selected.has(email.id);
    cb.onchange = (e) => {
      if (e.target.checked) {
        state.explorer.selected.add(email.id);
      } else {
        state.explorer.selected.delete(email.id);
      }
      updateActionBar();
    };
    chCell.appendChild(cb);

    // Sender Cell
    const senderCell = document.createElement('td');
    senderCell.className = 'email-sender-cell';
    senderCell.textContent = email.sender;

    // Subject/Snippet Cell
    const contentCell = document.createElement('td');
    contentCell.innerHTML = `
      <span class="email-subject-row">${escapeHtml(email.subject)}</span>
      <span class="email-snippet-row">${escapeHtml(email.snippet)}</span>
    `;

    // Date Cell
    const dateCell = document.createElement('td');
    dateCell.className = 'text-right text-muted';
    dateCell.textContent = formatDate(email.date);

    // Size Cell
    const sizeCell = document.createElement('td');
    sizeCell.className = 'text-right text-muted';
    sizeCell.textContent = formatBytes(email.size);

    // Category Cell
    const catCell = document.createElement('td');
    const catSpan = document.createElement('span');
    catSpan.className = `pill-category cat-pill-${email.category}`;
    catSpan.textContent = email.category.toLowerCase();
    catCell.appendChild(catSpan);

    tr.appendChild(chCell);
    tr.appendChild(senderCell);
    tr.appendChild(contentCell);
    tr.appendChild(dateCell);
    tr.appendChild(sizeCell);
    tr.appendChild(catCell);

    // Clicking row opens detailed email view
    tr.onclick = () => openEmailDetails(email);

    DOM.emailListBody.appendChild(tr);
  });
}

function updateActionBar() {
  const count = state.explorer.selected.size;
  if (count > 0) {
    DOM.selectedCount.textContent = count;
    DOM.explorerActionBar.classList.remove('hide');
  } else {
    DOM.explorerActionBar.classList.add('hide');
  }
}

async function runBatchAction(action) {
  const ids = Array.from(state.explorer.selected);
  if (ids.length === 0) return;

  const confirmMsg = action === 'delete' 
    ? `Are you sure you want to move ${ids.length} emails to Trash on Gmail?`
    : `Apply "${action}" operation on ${ids.length} emails?`;

  if (!confirm(confirmMsg)) return;

  try {
    const res = await fetch('/api/emails/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, action })
    });
    const result = await res.json();
    
    if (result.success) {
      // Refresh list
      state.explorer.selected.clear();
      loadEmails();
      // Reload stats in background
      loadStats();
    } else {
      alert(`Batch action failed: ${result.error}`);
    }
  } catch (err) {
    console.error('Batch action error:', err);
    alert('An error occurred executing the batch request.');
  }
}

// --- Email Details Modal ---
let activeEmailDetails = null;

function openEmailDetails(email) {
  activeEmailDetails = email;
  
  DOM.detailSubject.textContent = email.subject;
  DOM.detailFrom.textContent = `${email.sender} <${email.senderEmail}>`;
  DOM.detailDate.textContent = new Date(email.date).toLocaleString();
  
  DOM.detailCategory.textContent = email.category.toLowerCase();
  DOM.detailCategory.className = `detail-value text-category cat-pill-${email.category}`;
  
  // Render labels pills
  DOM.detailLabels.innerHTML = '';
  email.labels.forEach(lbl => {
    const span = document.createElement('span');
    span.className = `pill ${lbl === 'UNREAD' ? 'pill-unread' : ''}`;
    span.textContent = lbl;
    DOM.detailLabels.appendChild(span);
  });

  DOM.detailSnippet.textContent = email.snippet || '(No description snippet available)';
  
  DOM.emailDetailModal.classList.remove('hide');
}

// --- Rules Management & Logic ---
function setupRules() {
  // Adjust operator dropdown based on selected field type
  DOM.ruleField.addEventListener('change', (e) => {
    const val = e.target.value;
    
    // Clear operator
    DOM.ruleOperator.innerHTML = '';
    
    if (val === 'sender' || val === 'subject') {
      DOM.ruleOperator.innerHTML = `
        <option value="contains">Contains</option>
        <option value="equals">Equals</option>
      `;
      DOM.ruleValueContainer.innerHTML = `
        <label for="rule-value">Pattern / Value</label>
        <input type="text" id="rule-value" placeholder="e.g. newsletter or service@linkedin.com" required>
      `;
    } else if (val === 'category') {
      DOM.ruleOperator.innerHTML = `
        <option value="equals">Equals</option>
      `;
      DOM.ruleValueContainer.innerHTML = `
        <label for="rule-value">Gmail Category</label>
        <select id="rule-value">
          <option value="PRIMARY">Primary</option>
          <option value="PROMOTIONS">Promotions</option>
          <option value="UPDATES">Updates</option>
          <option value="SOCIAL">Social</option>
          <option value="FORUMS">Forums</option>
        </select>
      `;
    } else if (val === 'age_days') {
      DOM.ruleOperator.innerHTML = `
        <option value="older_than">Older Than</option>
      `;
      DOM.ruleValueContainer.innerHTML = `
        <label for="rule-value">Days Old</label>
        <input type="number" id="rule-value" min="1" placeholder="e.g. 30" required>
      `;
    } else if (val === 'size_kb') {
      DOM.ruleOperator.innerHTML = `
        <option value="larger_than">Larger Than (KB)</option>
      `;
      DOM.ruleValueContainer.innerHTML = `
        <label for="rule-value">Size Threshold (in KB)</label>
        <input type="number" id="rule-value" min="1" placeholder="e.g. 500" required>
      `;
    }

    // Cache the newly created rule-value element
    DOM.ruleValue = document.getElementById('rule-value');
  });

  // Save rule handler
  DOM.ruleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = getRuleFormPayload();

    try {
      const res = await fetch('/api/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await res.json();

      if (result.success) {
        alert('Rule saved successfully.');
        DOM.ruleForm.reset();
        loadRules();
      } else {
        alert(`Failed to save rule: ${result.error}`);
      }
    } catch (err) {
      console.error('Save rule error:', err);
    }
  });

  // Dry run handler
  DOM.ruleDryRunBtn.addEventListener('click', async () => {
    // Validate required fields
    if (!DOM.ruleValue.value) {
      alert('Please fill out the rule value pattern first.');
      return;
    }
    
    const payload = getRuleFormPayload();
    
    try {
      const res = await fetch('/api/rules/dryrun', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      
      showDryRunPreview(payload, data);
    } catch (err) {
      console.error('Dry run error:', err);
      alert('Dry run analysis failed.');
    }
  });

  // Run all active rules
  DOM.runAllRulesBtn.addEventListener('click', async () => {
    if (!confirm('Run all active auto-rules now? This modifies emails on Gmail and deletes/archives matching messages permanently from Inbox.')) return;

    DOM.runAllRulesBtn.disabled = true;
    DOM.runAllRulesBtn.textContent = 'Running Rules...';

    try {
      const res = await fetch('/api/rules/apply', { method: 'POST' });
      const result = await res.json();

      if (result.success) {
        // Build summary message
        const summary = result.results.map(r => {
          if (r.success) {
            return `Rule "${r.name}": affected ${r.count} emails.`;
          } else {
            return `Rule "${r.name}": failed (${r.error})`;
          }
        }).join('\n');

        alert(`Rules execution completed:\n\n${summary}`);
        loadStats();
      }
    } catch (err) {
      console.error('Error executing rules:', err);
    } finally {
      DOM.runAllRulesBtn.disabled = false;
      DOM.runAllRulesBtn.textContent = 'Run All Rules Now';
    }
  });
}

function getRuleFormPayload() {
  return {
    name: DOM.ruleName.value || `Auto ${DOM.ruleField.value}`,
    field: DOM.ruleField.value,
    operator: DOM.ruleOperator.value,
    value: DOM.ruleValue.value,
    action: DOM.ruleAction.value
  };
}

async function loadRules() {
  try {
    const res = await fetch('/api/rules');
    const rules = await res.json();
    state.rules = rules;

    DOM.activeRulesList.innerHTML = '';
    if (rules.length === 0) {
      DOM.activeRulesList.innerHTML = `<div class="text-center text-muted pad-20">No auto-rules created yet. Use the left form to make one.</div>`;
      return;
    }

    rules.forEach(rule => {
      const div = document.createElement('div');
      div.className = `rule-item ${!rule.active ? 'opacity-50' : ''}`;
      
      // Build visual description of rule
      let desc = '';
      if (rule.field === 'sender') {
        desc = `If Sender ${rule.operator} <code>${escapeHtml(rule.value)}</code>`;
      } else if (rule.field === 'subject') {
        desc = `If Subject ${rule.operator} <code>"${escapeHtml(rule.value)}"</code>`;
      } else if (rule.field === 'category') {
        desc = `If Category ${rule.operator} <code class="text-category">${rule.value.toLowerCase()}</code>`;
      } else if (rule.field === 'age_days') {
        desc = `If Message Age is older than <code>${rule.value} days</code>`;
      } else if (rule.field === 'size_kb') {
        desc = `If Message Size is larger than <code>${rule.value} KB</code>`;
      }

      div.innerHTML = `
        <div class="rule-item-content">
          <span class="rule-item-title">${escapeHtml(rule.name)}</span>
          <div class="rule-item-description">
            ${desc} &rarr; <span class="action-badge badge-${rule.action}">${rule.action}</span>
          </div>
        </div>
        <div class="rule-item-actions">
          <label class="switch">
            <input type="checkbox" class="rule-toggle" data-id="${rule.id}" ${rule.active ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
          <button class="delete-icon-btn rule-delete-btn" data-id="${rule.id}">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
          </button>
        </div>
      `;

      // Toggle rule active state listener
      div.querySelector('.rule-toggle').onchange = async (e) => {
        const active = e.target.checked;
        await toggleRuleActive(rule.id, active);
      };

      // Delete rule click listener
      div.querySelector('.rule-delete-btn').onclick = async () => {
        if (confirm(`Delete the rule "${rule.name}"?`)) {
          await deleteRule(rule.id);
        }
      };

      DOM.activeRulesList.appendChild(div);
    });

  } catch (err) {
    console.error('Error loading rules:', err);
  }
}

async function toggleRuleActive(id, active) {
  try {
    await fetch(`/api/rules/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active })
    });
    loadRules();
  } catch (err) {
    console.error('Toggle rule active status failed:', err);
  }
}

async function deleteRule(id) {
  try {
    await fetch(`/api/rules/${id}`, { method: 'DELETE' });
    loadRules();
  } catch (err) {
    console.error('Delete rule failed:', err);
  }
}

// --- Dry Run Preview Rendering ---
function showDryRunPreview(rule, data) {
  DOM.dryrunModalTitle.textContent = `Dry Run: "${rule.name}"`;
  DOM.dryrunMatchCount.textContent = formatNumber(data.count);

  DOM.dryrunSampleBody.innerHTML = '';
  if (data.sample && data.sample.length > 0) {
    data.sample.forEach(email => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${escapeHtml(email.sender)}</strong><br><small class="text-muted">${escapeHtml(email.sender_email)}</small></td>
        <td>${escapeHtml(email.subject)}</td>
        <td class="text-right text-muted">${formatDate(email.date)}</td>
        <td><span class="pill-category cat-pill-${email.category}">${email.category.toLowerCase()}</span></td>
      `;
      DOM.dryrunSampleBody.appendChild(tr);
    });
  } else {
    DOM.dryrunSampleBody.innerHTML = `<tr><td colspan="4" class="text-center text-muted pad-20">No emails matched this rule.</td></tr>`;
  }

  DOM.dryrunModal.classList.remove('hide');
}

// --- Settings Actions ---
function setupSettings() {
  DOM.clearDbBtn.addEventListener('click', async () => {
    if (!confirm('Warning: This clears the local SQLite cache database. Your emails will NOT be deleted from Gmail, but you will need to re-run the sync process to load your data. Proceed?')) return;
    
    try {
      // Express deletes DB cache on custom post endpoint
      const res = await fetch('/api/emails', { method: 'GET' }); // Quick status
      // We'll perform database clearing via server endpoint. Let's make an endpoint.
      // Wait, let's look if we added clear cache endpoint.
      // Let's create an endpoint in server.js to clear cache. We'll add POST /api/cache/clear.
      const clearRes = await fetch('/api/cache/clear', { method: 'POST' });
      const clearData = await clearRes.json();
      if (clearData.success) {
        alert('Cache cleared successfully.');
        loadStats();
      } else {
        alert('Failed to clear cache.');
      }
    } catch (err) {
      console.error('Clear DB failed:', err);
    }
  });
}

// --- Modals Setup ---
function setupModals() {
  DOM.closeDryrunBtn.onclick = () => DOM.dryrunModal.classList.add('hide');
  DOM.closeDetailBtn.onclick = () => DOM.emailDetailModal.classList.add('hide');

  DOM.detailDeleteBtn.onclick = async () => {
    if (!activeEmailDetails) return;
    if (!confirm('Move this email to Trash on Gmail?')) return;

    try {
      const res = await fetch('/api/emails/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [activeEmailDetails.id], action: 'delete' })
      });
      const result = await res.json();
      if (result.success) {
        DOM.emailDetailModal.classList.add('hide');
        loadEmails();
        loadStats();
      }
    } catch (e) {
      console.error('Delete email failed:', e);
    }
  };
}

// --- Helper Functions ---
function formatNumber(num) {
  return new Intl.NumberFormat().format(num);
}

function formatBytes(bytes) {
  if (bytes === 0) return '0.00 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { 
    month: 'short', 
    day: 'numeric', 
    year: 'numeric' 
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
