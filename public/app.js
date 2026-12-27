(() => {
  const $ = (selector) => document.querySelector(selector);
  const ALL_ENVIRONMENTS = '__all__';
  const state = { token: localStorage.getItem('vt_token'), user: JSON.parse(localStorage.getItem('vt_user') || 'null'), environments: [], archivedEnvironments: [], selectedEnvironmentIds: [], accessRoles: [], accessUsers: [], auditEvents: [], availablePermissions: [], settingsSection: 'environments', selectedId: null, components: [], wallboardRows: [], wallboardTimer: null, wallboardLoading: false, namespaceCount: null, namespaceFilter: null, selectedRun: null, editingId: null, editingHasCredential: false, editingOriginalConnectionMode: null, rulesEnvironmentId: null, timer: null, dataView: 'workloads', historyTarget: null };
  const wallboardExportColumns = [ ['environment', 'Environment name'], ['environmentType', 'Environment type'], ['namespace', 'Namespace'], ['workloadKind', 'Workload kind'], ['workload', 'Workload / application'], ['container', 'Container'], ['image', 'Image'], ['tag', 'Tag'], ['digest', 'Digest'], ['podCount', 'Pod count'], ['collectedAt', 'Collected at'] ];
  const generalExportGroups = [ ['cluster', 'Cluster details', 'Kubernetes version, node count, namespace count'], ['collection', 'Environment & collection', 'Environment, type, context, last collection and status'], ['tools_host', 'Client tools & host', 'kubectl, EKS-A CLI, collector OS and node OS images'] ];
  const generalExportColumns = { cluster: ['kubernetes', 'nodes', 'namespaces'], collection: ['environment', 'type', 'connection', 'context', 'collectedAt', 'status'], tools_host: ['kubectl', 'eksa', 'hostOs', 'nodeOs'] };
  let wallboardExportSource = 'overview';
  let wallboardExportRows = [];
  const els = {
    loginView: $('#loginView'), appView: $('#appView'), loginForm: $('#loginForm'), loginError: $('#loginError'), environmentList: $('#environmentList'), componentsBody: $('#componentsBody'), namespaceFilter: $('#namespaceFilter'), search: $('#searchInput'), notice: $('#notice'), environmentDialog: $('#environmentDialog'), environmentForm: $('#environmentForm'), environmentFormError: $('#environmentFormError'), rulesDialog: $('#rulesDialog'), rulesForm: $('#rulesForm'), rulesFormError: $('#rulesFormError'), rulesList: $('#rulesList'), historyDialog: $('#historyDialog'), historyBody: $('#historyBody'),
  };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const formatDate = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
  const selected = () => state.environments.find((env) => env.id === state.selectedId) || state.archivedEnvironments.find((env) => env.id === state.selectedId);
  const can = (permission) => Boolean(state.user?.isSuperAdmin || state.user?.permissions?.includes(permission));
  const headers = (extra = {}) => ({ ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}), ...extra });

  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, { ...options, headers: headers({ ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) }) });
    if (response.status === 401) { signOut(); throw new Error('Your session expired. Please sign in again.'); }
    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try { const body = await response.json(); message = Array.isArray(body.message) ? body.message.join(', ') : body.message || message; } catch { /* non JSON response */ }
      throw new Error(message);
    }
    if (response.status === 204) return null;
    return response;
  }
  async function json(path, options = {}) { return (await api(path, options)).json(); }
  function showNotice(message, isError = false) {
    els.notice.textContent = message; els.notice.classList.toggle('error', isError); els.notice.classList.remove('hidden');
    clearTimeout(state.timer); state.timer = setTimeout(() => els.notice.classList.add('hidden'), 6500);
  }
  function signOut() {
    state.token = null; state.user = null; state.environments = []; state.selectedId = null;
    localStorage.removeItem('vt_token'); localStorage.removeItem('vt_user');
    els.appView.classList.add('hidden'); els.loginView.classList.remove('hidden');
  }
  function setAuthenticated() {
    els.loginView.classList.add('hidden'); els.appView.classList.remove('hidden');
    const admin = Boolean(state.user?.isSuperAdmin);
    $('#userName').textContent = state.user?.name || state.user?.email || 'User';
    $('#userInitial').textContent = (state.user?.name || state.user?.email || 'U').trim().charAt(0).toUpperCase();
    $('#userRole').textContent = state.user?.accessRoleName || (admin ? 'Super Admin' : 'No role');
    document.querySelectorAll('[data-permission]').forEach((node) => node.classList.toggle('hidden', !can(node.dataset.permission)));
    document.querySelectorAll('.super-admin-only').forEach((node) => node.classList.toggle('hidden', !admin));
    loadEnvironments();
  }
  function renderEnvironmentList() {
    $('#allEnvironments').classList.toggle('active', state.selectedId === ALL_ENVIRONMENTS);
    const selectionBar = $('#environmentSelectionBar');
    selectionBar.classList.toggle('hidden', !state.selectedEnvironmentIds.length || !can('reports:export'));
    $('#environmentSelectionCount').textContent = `${state.selectedEnvironmentIds.length} ENVIRONMENT${state.selectedEnvironmentIds.length === 1 ? '' : 'S'} SELECTED`;
    if (!state.environments.length) {
      els.environmentList.innerHTML = '<div class="empty-cell">No environments configured.</div>';
      $('#metricEnvironments').textContent = '0'; return;
    }
    $('#metricEnvironments').textContent = String(state.environments.length).padStart(2, '0');
    els.environmentList.innerHTML = state.environments.map((env) => {
      const latestRun = env.runs?.[0];
      return `<div class="environment-item ${env.id === state.selectedId ? 'active' : ''} ${latestRun?.status === 'SUCCEEDED' ? 'has-run' : ''}"><i class="env-indicator"></i><button class="environment-select" data-env-id="${escapeHtml(env.id)}"><span class="env-name">${escapeHtml(env.name)}</span><span class="env-meta">${escapeHtml(env.type)}${latestRun ? ` · ${escapeHtml(latestRun.status)}` : ' · NO RUNS'}</span></button><span class="env-count">${latestRun ? formatDate(latestRun.startedAt).split(',')[0] : '—'}</span>${can('reports:export') ? `<label class="environment-pick" title="Select ${escapeHtml(env.name)} for export"><input type="checkbox" data-env-pick="${escapeHtml(env.id)}" aria-label="Select ${escapeHtml(env.name)} for export" ${state.selectedEnvironmentIds.includes(env.id) ? 'checked' : ''} /></label>` : ''}${can('environment:manage') ? `<button type="button" class="environment-delete ${can('reports:export') ? 'has-pick' : ''}" data-env-archive="${escapeHtml(env.id)}" aria-label="Archive ${escapeHtml(env.name)}" title="Archive environment">×</button>` : ''}</div>`;
    }).join('');
    els.environmentList.querySelectorAll('[data-env-id]').forEach((button) => button.addEventListener('click', () => selectEnvironment(button.dataset.envId)));
    els.environmentList.querySelectorAll('[data-env-pick]').forEach((input) => input.addEventListener('change', () => {
      const id = input.dataset.envPick;
      state.selectedEnvironmentIds = input.checked ? [...new Set([...state.selectedEnvironmentIds, id])] : state.selectedEnvironmentIds.filter((selectedId) => selectedId !== id);
      renderEnvironmentList();
    }));
    els.environmentList.querySelectorAll('[data-env-archive]').forEach((button) => button.addEventListener('click', (event) => { event.stopPropagation(); archiveEnvironment(button.dataset.envArchive); }));
  }
  async function archiveEnvironment(id) {
    const env = state.environments.find((item) => item.id === id);
    if (!env || !window.confirm(`Archive environment "${env.name}"? Its collected data and history will be preserved. You can restore it from Settings.`)) return;
    try {
      await json(`/environments/${encodeURIComponent(env.id)}`, { method: 'DELETE' });
      await loadEnvironments(env.id);
      showNotice(`Environment "${env.name}" archived. Its data is preserved.`);
    } catch (error) { showNotice(error.message, true); }
  }
  async function restoreEnvironment(id) {
    const env = state.archivedEnvironments.find((item) => item.id === id);
    if (!env) return;
    try { await json(`/environments/${encodeURIComponent(id)}/restore`, { method: 'POST' }); await loadEnvironments(id); showNotice(`Environment "${env.name}" restored.`); }
    catch (error) { showNotice(error.message, true); }
  }
  async function permanentlyDeleteEnvironment(id) {
    const env = state.archivedEnvironments.find((item) => item.id === id);
    if (!env || !window.confirm(`Permanently delete "${env.name}" and all its collected data and history? This cannot be undone.`)) return;
    if (window.prompt(`Type ${env.name} to confirm permanent deletion:`) !== env.name) return;
    try { await json(`/environments/${encodeURIComponent(id)}/permanent`, { method: 'DELETE' }); if (state.selectedId === id) state.selectedId = null; await loadEnvironments(); showNotice(`Environment "${env.name}" and its history were permanently deleted.`); }
    catch (error) { showNotice(error.message, true); }
  }
  function renderSettings() {
    if (state.settingsSection === 'snapshots' || state.settingsSection === 'email') void loadSnapshotSettings();
    if (state.settingsSection === 'users' && can('users:manage')) void loadAccessControl();
    const body = $('#settingsEnvironmentBody');
    $('#settingsEnvironmentCount').textContent = `${state.environments.length} ENVIRONMENT${state.environments.length === 1 ? '' : 'S'}`;
    if (!state.environments.length) {
      body.innerHTML = `<tr><td colspan="6" class="empty-cell">No environments configured. ${can('environment:manage') ? 'Add one to start discovering namespaces.' : 'Ask an administrator to configure an environment.'}</td></tr>`;
    } else {
      const admin = can('environment:manage');
      body.innerHTML = state.environments.map((env) => {
        const run = env.runs?.[0]; const status = run?.status || 'NOT RUN';
        return `<tr><td><button class="settings-env-link" data-settings-select="${escapeHtml(env.id)}">${escapeHtml(env.name)}</button></td><td>${escapeHtml(env.type)}</td><td><span class="namespace-cell">${escapeHtml(env.username || env.kubeContext || 'Local kubeconfig')}${env.host ? `@${escapeHtml(env.host)}:${escapeHtml(env.port)}` : ''}</span></td><td><span class="settings-status ${status === 'SUCCEEDED' ? 'success' : status === 'FAILED' ? 'failure' : ''}">${escapeHtml(status)}</span></td><td>${escapeHtml(formatDate(run?.finishedAt || run?.startedAt))}</td><td>${admin ? `<div class="settings-actions"><button class="text-button" data-settings-test="${escapeHtml(env.id)}">Test</button><button class="text-button" data-settings-edit="${escapeHtml(env.id)}">Edit</button><button class="text-button danger" data-settings-archive="${escapeHtml(env.id)}">Archive</button></div>` : '—'}</td></tr>`;
      }).join('');
    }
    body.querySelectorAll('[data-settings-select]').forEach((button) => button.addEventListener('click', async () => { state.selectedId = button.dataset.settingsSelect; setPage('overview'); await selectEnvironment(state.selectedId); }));
    body.querySelectorAll('[data-settings-edit]').forEach((button) => button.addEventListener('click', () => openEnvironment(state.environments.find((env) => env.id === button.dataset.settingsEdit))));
    body.querySelectorAll('[data-settings-test]').forEach((button) => button.addEventListener('click', async () => { state.selectedId = button.dataset.settingsTest; await testConnection(); }));
    body.querySelectorAll('[data-settings-archive]').forEach((button) => button.addEventListener('click', () => archiveEnvironment(button.dataset.settingsArchive)));
    const archivedBody = $('#archivedEnvironmentBody');
    $('#archivedEnvironmentCount').textContent = `${state.archivedEnvironments.length} ARCHIVED`;
    archivedBody.innerHTML = state.archivedEnvironments.length ? state.archivedEnvironments.map((env) => {
      const run = env.runs?.[0];
      return `<tr><td><strong>${escapeHtml(env.name)}</strong></td><td>${escapeHtml(env.type)}</td><td>${escapeHtml(formatDate(env.deletedAt))}</td><td>${escapeHtml(formatDate(run?.finishedAt || run?.startedAt))}</td><td><div class="settings-actions"><button class="text-button" data-archived-view="${escapeHtml(env.id)}">View details</button><button class="text-button" data-archived-restore="${escapeHtml(env.id)}">Restore</button><button class="text-button danger" data-archived-delete="${escapeHtml(env.id)}">Delete permanently</button></div></td></tr>`;
    }).join('') : '<tr><td colspan="5" class="empty-cell">No archived environments.</td></tr>';
    archivedBody.querySelectorAll('[data-archived-view]').forEach((button) => button.addEventListener('click', async () => { await selectEnvironment(button.dataset.archivedView); setPage('overview'); showNotice('Viewing archived environment details. Collection and editing are disabled until you restore it.'); }));
    archivedBody.querySelectorAll('[data-archived-restore]').forEach((button) => button.addEventListener('click', () => restoreEnvironment(button.dataset.archivedRestore)));
    archivedBody.querySelectorAll('[data-archived-delete]').forEach((button) => button.addEventListener('click', () => permanentlyDeleteEnvironment(button.dataset.archivedDelete)));
  }
  async function loadAccessControl() {
    try { const [data, events] = await Promise.all([json('/auth/access-control'), json('/auth/audit-events')]); state.accessRoles = data.roles; state.accessUsers = data.users; state.availablePermissions = data.permissions; state.auditEvents = events; renderAccessControl(); renderAuditEvents(); }
    catch (error) { showNotice(error.message, true); }
  }
  function renderAuditEvents() {
    const body = $('#auditEventsBody'); if (!body) return;
    const actionLabels = { EXCEL_EXPORTED: 'Excel exported', COLLECTION_REFRESHED: 'Collection refreshed', COLLECTION_FAILED: 'Collection failed', ENVIRONMENT_CREATED: 'Environment created', ENVIRONMENT_UPDATED: 'Environment updated', ENVIRONMENT_ARCHIVED: 'Environment archived', ENVIRONMENT_RESTORED: 'Environment restored', ENVIRONMENT_DELETED_PERMANENTLY: 'Environment permanently deleted', CONNECTION_TESTED: 'Connection tested', ROLE_CREATED: 'Role created', ROLE_UPDATED: 'Role updated', ROLE_DELETED: 'Role deleted', USER_CREATED: 'User created', USER_DISABLED: 'User disabled', USER_ENABLED: 'User enabled', USER_ROLE_CHANGED: 'User role changed', USER_PASSWORD_RESET: 'User password reset', USER_UPDATED: 'User updated' };
    body.innerHTML = state.auditEvents.length ? state.auditEvents.map((event) => {
      const details = event.details && typeof event.details === 'object' ? event.details : {};
      const detailText = Object.entries(details).filter(([key]) => ['status', 'components', 'namespaces', 'succeeded', 'failed', 'total', 'permissionCount', 'accessRole', 'namespace'].includes(key)).map(([key, value]) => `${key}: ${value}`).join(' · ');
      const envCount = Array.isArray(details.environmentIds) ? `${details.environmentIds.length || 'All'} env(s)` : '';
      return `<tr><td>${escapeHtml(formatDate(event.createdAt))}</td><td>${escapeHtml(event.actorName)}</td><td>${escapeHtml(actionLabels[event.action] || event.action.replaceAll('_', ' ').toLowerCase())}</td><td>${escapeHtml(event.targetName || event.targetType)}</td><td>${escapeHtml([detailText, envCount].filter(Boolean).join(' · ') || '—')}</td></tr>`;
    }).join('') : '<tr><td colspan="5" class="empty-cell">No activity recorded yet.</td></tr>';
  }
  function renderAccessControl() {
    const roleSelect = $('#accessUserForm').elements.accessRoleId;
    roleSelect.innerHTML = '<option value="" disabled>Select a role</option>' + state.accessRoles.map((role) => `<option value="${escapeHtml(role.id)}">${escapeHtml(role.name)}</option>`).join('');
    roleSelect.value = '';
    $('#rolePermissionChoices').innerHTML = state.availablePermissions.map((permission) => `<label class="permission-choice"><input type="checkbox" name="permissions" value="${escapeHtml(permission.key)}"><span>${escapeHtml(permission.label)}</span></label>`).join('');
    $('#accessRolesBody').innerHTML = state.accessRoles.map((role) => `<tr><td><strong>${escapeHtml(role.name)}</strong>${role.isSystem ? '<span class="role-system">BUILT-IN ROLE</span>' : ''}</td><td>${role.permissions.length}</td><td>${role._count?.users ?? state.accessUsers.filter((user) => user.accessRoleId === role.id).length}</td><td><div class="settings-actions"><button class="text-button" data-role-edit="${escapeHtml(role.id)}">Edit</button>${role.isSystem ? '' : `<button class="text-button danger" data-role-delete="${escapeHtml(role.id)}">Delete</button>`}</div></td></tr>`).join('') || '<tr><td colspan="4" class="empty-cell">No roles are configured.</td></tr>';
    $('#accessUsersBody').innerHTML = state.accessUsers.map((user) => `<tr class="${user.isActive ? '' : 'access-user-inactive'}"><td><strong>${escapeHtml(user.name)}</strong><span class="role-system">${escapeHtml(user.email)}${user.isSuperAdmin ? ' · SUPER ADMIN' : ''}</span></td><td>${user.isSuperAdmin ? 'Super Admin' : `<select aria-label="Role for ${escapeHtml(user.name)}" data-user-role="${escapeHtml(user.id)}">${state.accessRoles.map((role) => `<option value="${escapeHtml(role.id)}" ${user.accessRoleId === role.id ? 'selected' : ''}>${escapeHtml(role.name)}</option>`).join('')}</select>`}</td><td>${user.isActive ? 'ACTIVE' : 'DISABLED'}</td><td>${user.isSuperAdmin ? 'Protected account' : `<button class="text-button ${user.isActive ? 'danger' : ''}" data-user-toggle="${escapeHtml(user.id)}" data-active="${user.isActive}">${user.isActive ? 'Disable' : 'Enable'}</button>`}</td></tr>`).join('') || '<tr><td colspan="4" class="empty-cell">No users found.</td></tr>';
    $('#rolePermissionChoices').querySelectorAll('input').forEach((input) => { input.checked = false; });
    $('#accessRolesBody').querySelectorAll('[data-role-edit]').forEach((button) => button.addEventListener('click', () => {
      const role = state.accessRoles.find((item) => item.id === button.dataset.roleEdit); if (!role) return;
      const form = $('#accessRoleForm'); form.elements.id.value = role.id; form.elements.name.value = role.name; form.elements.name.readOnly = role.isSystem; form.elements.description.value = role.description || '';
      $('#rolePermissionChoices').querySelectorAll('input').forEach((input) => { input.checked = role.permissions.includes(input.value); });
      $('#cancelAccessRoleEdit').classList.remove('hidden');
    }));
    $('#accessRolesBody').querySelectorAll('[data-role-delete]').forEach((button) => button.addEventListener('click', async () => {
      const role = state.accessRoles.find((item) => item.id === button.dataset.roleDelete); if (!role || !window.confirm(`Delete role "${role.name}"?`)) return;
      try { await json(`/auth/roles/${encodeURIComponent(role.id)}`, { method: 'DELETE' }); await loadAccessControl(); showNotice(`Role "${role.name}" deleted.`); }
      catch (error) { showNotice(error.message, true); }
    }));
    $('#accessUsersBody').querySelectorAll('[data-user-role]').forEach((select) => select.addEventListener('change', async () => {
      try { await json(`/auth/users/${encodeURIComponent(select.dataset.userRole)}`, { method: 'PATCH', body: JSON.stringify({ accessRoleId: select.value }) }); await loadAccessControl(); showNotice('User role updated.'); }
      catch (error) { showNotice(error.message, true); await loadAccessControl(); }
    }));
    $('#accessUsersBody').querySelectorAll('[data-user-toggle]').forEach((button) => button.addEventListener('click', async () => {
      const active = button.dataset.active === 'true';
      try { await json(`/auth/users/${encodeURIComponent(button.dataset.userToggle)}`, { method: 'PATCH', body: JSON.stringify({ isActive: !active }) }); await loadAccessControl(); showNotice(active ? 'User disabled.' : 'User enabled.'); }
      catch (error) { showNotice(error.message, true); }
    }));
  }
  async function saveAccessRole(event) {
    event.preventDefault(); const form = $('#accessRoleForm');
    const body = { name: form.elements.name.value.trim(), description: form.elements.description.value.trim(), permissions: [...form.querySelectorAll('[name="permissions"]:checked')].map((input) => input.value) };
    const id = form.elements.id.value;
    try { await json(id ? `/auth/roles/${encodeURIComponent(id)}` : '/auth/roles', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) }); resetAccessRoleForm(); await loadAccessControl(); showNotice(id ? 'Role updated.' : 'Role created.'); }
    catch (error) { showNotice(error.message, true); }
  }
  function resetAccessRoleForm() { const form = $('#accessRoleForm'); form.reset(); form.elements.id.value = ''; form.elements.name.readOnly = false; $('#cancelAccessRoleEdit').classList.add('hidden'); }
  async function createAccessUser(event) {
    event.preventDefault(); const form = $('#accessUserForm'); const body = Object.fromEntries(new FormData(form).entries());
    try { await json('/auth/users', { method: 'POST', body: JSON.stringify(body) }); form.reset(); await loadAccessControl(); showNotice('User created. Share the temporary password securely.'); }
    catch (error) { showNotice(error.message, true); }
  }
  function renderChoiceList(id, title, options, selectedValues = ['*']) {
    const container = $(`#${id}`); const all = selectedValues.includes('*') || !selectedValues.length;
    container.classList.toggle('is-disabled', options.length === 0);
    container.innerHTML = `<label class="choice-card choice-all"><input type="checkbox" data-choice-all ${all ? 'checked' : ''}><span><strong>${escapeHtml(title)}</strong><small>Include every matching item</small></span></label>` + options.map((option) => `<label class="choice-card"><input type="checkbox" data-choice-value="${escapeHtml(option.value)}" ${!all && selectedValues.includes(option.value) ? 'checked' : ''}><span><strong>${escapeHtml(option.label)}</strong>${option.detail ? `<small>${escapeHtml(option.detail)}</small>` : ''}</span></label>`).join('');
  }
  function readChoices(id) {
    const container = $(`#${id}`);
    if (container.querySelector('[data-choice-all]')?.checked) return ['*'];
    return [...container.querySelectorAll('[data-choice-value]:checked')].map((input) => input.dataset.choiceValue);
  }
  function selectedEnvironmentIds() {
    const values = readChoices('profileEnvironmentChoices');
    return values.includes('*') ? [] : values;
  }
  function profileSelectionBody() {
    return { environmentIds: selectedEnvironmentIds(), namespacePatterns: readChoices('profileNamespaceChoices'), workloadPatterns: readChoices('profileWorkloadChoices') };
  }
  async function loadNamespaceChoices(preferred = ['*'], loadWorkloads = true) {
    const environmentIds = selectedEnvironmentIds();
    const environments = environmentIds.length ? state.environments.filter((env) => environmentIds.includes(env.id)) : state.environments;
    const rows = (await Promise.all(environments.map((env) => json(`/environments/${encodeURIComponent(env.id)}/namespaces`)))).flat();
    const names = [...new Set(rows.map((row) => row.name))].sort((a, b) => a.localeCompare(b));
    const kept = preferred.includes('*') ? ['*'] : preferred.filter((name) => names.includes(name));
    renderChoiceList('profileNamespaceChoices', 'All namespaces', names.map((name) => ({ value: name, label: name })), kept.length ? kept : ['*']);
    if (loadWorkloads) await loadWorkloadChoices(['*']);
  }
  async function loadWorkloadChoices(preferred = ['*']) {
    const environmentIds = selectedEnvironmentIds();
    const environments = environmentIds.length ? state.environments.filter((env) => environmentIds.includes(env.id)) : state.environments;
    const namespacePatterns = readChoices('profileNamespaceChoices');
    const namespaces = namespacePatterns.includes('*') ? ['*'] : namespacePatterns;
    const requests = environments.flatMap((env) => namespaces.map((namespace) => {
      const query = new URLSearchParams(); if (namespace !== '*') query.set('namespace', namespace);
      return json(`/environments/${encodeURIComponent(env.id)}/components?${query}`);
    }));
    const components = (await Promise.all(requests)).flat();
    const workloadMap = new Map();
    for (const item of components) {
      const selector = `${item.namespace}/${item.workload}`;
      const current = workloadMap.get(selector) || { value: selector, label: item.workload, namespaces: new Set(), kinds: new Set() };
      current.namespaces.add(item.namespace); current.kinds.add(item.workloadKind); workloadMap.set(selector, current);
    }
    const options = [...workloadMap.values()].sort((a, b) => a.label.localeCompare(b.label)).map((item) => ({ value: item.value, label: item.label, detail: `${[...item.namespaces].join(', ')} · ${[...item.kinds].join(', ')}` }));
    const names = options.map((item) => item.value);
    const kept = preferred.includes('*') ? ['*'] : preferred.filter((name) => names.includes(name));
    renderChoiceList('profileWorkloadChoices', 'All workloads / Pods', options, kept.length ? kept : ['*']);
  }
  function wireProfileChoiceChanges() {
    for (const [id, next] of [['profileEnvironmentChoices', 'namespaces'], ['profileNamespaceChoices', 'workloads'], ['profileWorkloadChoices', 'compare']]) {
      const container = $(`#${id}`);
      container.addEventListener('change', async (event) => {
        const target = event.target;
        if (target.matches('[data-choice-all]') && target.checked) container.querySelectorAll('[data-choice-value]').forEach((input) => { input.checked = false; });
        if (target.matches('[data-choice-value]') && target.checked && container.querySelector('[data-choice-all]')) container.querySelector('[data-choice-all]').checked = false;
        if (!container.querySelector('[data-choice-all]')?.checked && !container.querySelector('[data-choice-value]:checked')) container.querySelector('[data-choice-all]').checked = true;
        if (next === 'namespaces') await loadNamespaceChoices(readChoices('profileNamespaceChoices'));
        else if (next === 'workloads') await loadWorkloadChoices();
        else $('#comparisonPreview').classList.add('hidden');
      });
    }
  }
  function resetSnapshotProfileForm() {
    const form = $('#snapshotProfileForm'); form.reset(); form.elements.id.value = '';
    form.querySelector('button[type="submit"]').textContent = 'Save profile';
    $('#cancelSnapshotProfile').classList.add('hidden'); $('#comparisonPreview').classList.add('hidden');
    renderChoiceList('profileEnvironmentChoices', 'All environments', state.environments.map((env) => ({ value: env.id, label: env.name, detail: env.type })), ['*']);
    void loadNamespaceChoices(['*']);
  }
  async function loadSnapshotSettings() {
    if (!can('snapshots:manage') || !$('#snapshotProfilesBody')) return;
    try {
      const [profiles, mail] = await Promise.all([json('/snapshots/profiles'), json('/snapshots/mail')]);
      const currentEnvironmentValues = $('#profileEnvironmentChoices').children.length ? readChoices('profileEnvironmentChoices') : ['*'];
      const currentNamespaceValues = $('#profileNamespaceChoices').children.length ? readChoices('profileNamespaceChoices') : ['*'];
      const currentWorkloadValues = $('#profileWorkloadChoices').children.length ? readChoices('profileWorkloadChoices') : ['*'];
      renderChoiceList('profileEnvironmentChoices', 'All environments', state.environments.map((env) => ({ value: env.id, label: env.name, detail: env.type })), currentEnvironmentValues);
      await loadNamespaceChoices(currentNamespaceValues, false); await loadWorkloadChoices(currentWorkloadValues);
      const body = $('#snapshotProfilesBody');
      body.innerHTML = profiles.length ? profiles.map((profile) => {
        const envNames = profile.environmentIds.length ? state.environments.filter((env) => profile.environmentIds.includes(env.id)).map((env) => env.name).join(', ') : 'All environments';
        const selectors = `${profile.namespacePatterns.join(', ')} / ${profile.workloadPatterns.join(', ')}`;
        const comparisonButton = (profile.environmentIds.length || state.environments.length) >= 2 ? `<button type="button" class="text-button" data-profile-compare="${escapeHtml(profile.id)}">Compare</button>` : '';
        return `<tr><td><strong>${escapeHtml(profile.name)}</strong><span class="workload-kind">${escapeHtml(selectors)}</span></td><td>${escapeHtml(envNames)}</td><td>${profile.intervalMinutes ? `${profile.intervalMinutes} min` : 'Manual'}</td><td>${profile.enabled ? 'SCHEDULED' : 'MANUAL'}</td><td>${escapeHtml(formatDate(profile.nextRunAt))}</td><td>${escapeHtml(formatDate(profile.lastRunAt))}<span class="workload-kind">${escapeHtml(profile.lastStatus || '')} ${escapeHtml(profile.lastMessage || '')}</span></td><td><div class="settings-actions"><button type="button" class="text-button" data-profile-capture="${escapeHtml(profile.id)}">Snapshot</button><button type="button" class="text-button" data-profile-export="${escapeHtml(profile.id)}">Export</button>${comparisonButton}<button type="button" class="text-button" data-profile-edit="${escapeHtml(profile.id)}">Edit</button><button type="button" class="text-button danger" data-profile-delete="${escapeHtml(profile.id)}">Delete</button></div></td></tr>`;
      }).join('') : '<tr><td colspan="7" class="empty-cell">No snapshot profiles saved yet.</td></tr>';
      body.querySelectorAll('[data-profile-capture]').forEach((button) => button.addEventListener('click', async () => {
        button.disabled = true; button.textContent = 'Capturing…';
        try { const result = await json(`/snapshots/profiles/${encodeURIComponent(button.dataset.profileCapture)}/capture`, { method: 'POST' }); showNotice(`Snapshot complete: ${result.snapshotComponents} components recorded across ${result.succeeded}/${result.environments} environments.`, result.failed > 0); await loadSnapshotSettings(); }
        catch (error) { showNotice(error.message, true); } finally { button.disabled = false; }
      }));
      body.querySelectorAll('[data-profile-export]').forEach((button) => button.addEventListener('click', async () => {
        try { const response = await api(`/snapshots/profiles/${encodeURIComponent(button.dataset.profileExport)}/export.xlsx`); const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `snapshot-profile-${button.dataset.profileExport}.xlsx`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url); }
        catch (error) { showNotice(error.message, true); }
      }));
      body.querySelectorAll('[data-profile-compare]').forEach((button) => button.addEventListener('click', async () => {
        try { const response = await api(`/snapshots/profiles/${encodeURIComponent(button.dataset.profileCompare)}/compare.xlsx`); const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `comparison-${button.dataset.profileCompare}.xlsx`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url); }
        catch (error) { showNotice(error.message, true); }
      }));
      body.querySelectorAll('[data-profile-edit]').forEach((button) => button.addEventListener('click', async () => {
        const profile = profiles.find((item) => item.id === button.dataset.profileEdit); if (!profile) return;
        const form = $('#snapshotProfileForm'); form.elements.id.value = profile.id; form.elements.name.value = profile.name; form.elements.intervalMinutes.value = profile.intervalMinutes ?? '';
        renderChoiceList('profileEnvironmentChoices', 'All environments', state.environments.map((env) => ({ value: env.id, label: env.name, detail: env.type })), profile.environmentIds.length ? profile.environmentIds : ['*']);
        await loadNamespaceChoices(profile.namespacePatterns, false); await loadWorkloadChoices(profile.workloadPatterns);
        form.elements.emailRecipients.value = profile.emailRecipients || ''; form.elements.enabled.checked = profile.enabled;
        form.querySelector('button[type="submit"]').textContent = 'Update profile'; $('#cancelSnapshotProfile').classList.remove('hidden'); form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }));
      body.querySelectorAll('[data-profile-delete]').forEach((button) => button.addEventListener('click', async () => {
        const profile = profiles.find((item) => item.id === button.dataset.profileDelete); if (!profile || !window.confirm(`Delete snapshot profile "${profile.name}"?`)) return;
        try { await json(`/snapshots/profiles/${encodeURIComponent(profile.id)}`, { method: 'DELETE' }); await loadSnapshotSettings(); }
        catch (error) { showNotice(error.message, true); }
      }));
      const mailForm = $('#mailSettingsForm');
      for (const key of ['smtpHost', 'smtpPort', 'username', 'fromAddress', 'defaultRecipients']) mailForm.elements[key].value = mail[key] ?? (key === 'smtpPort' ? 587 : '');
      mailForm.elements.secure.checked = Boolean(mail.secure); mailForm.elements.password.value = '';
      mailForm.elements.password.placeholder = mail.hasPassword ? 'Leave blank to keep saved password' : 'SMTP account password';
      $('#mailSettingsStatus').textContent = mail.configured ? 'SMTP is configured. Password is stored encrypted.' : 'Configure SMTP to receive scheduled snapshot reports.';
    } catch (error) { showNotice(`Snapshot settings could not load: ${error.message}`, true); }
  }
  async function saveSnapshotProfile(event) {
    event.preventDefault();
    const form = $('#snapshotProfileForm');
    const selection = profileSelectionBody();
    const body = { name: form.elements.name.value.trim(), ...selection, intervalMinutes: form.elements.intervalMinutes.value ? Number(form.elements.intervalMinutes.value) : null, enabled: form.elements.enabled.checked, emailRecipients: form.elements.emailRecipients.value.trim() || null };
    const id = form.elements.id.value;
    try { await json(id ? `/snapshots/profiles/${encodeURIComponent(id)}` : '/snapshots/profiles', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) }); resetSnapshotProfileForm(); await loadSnapshotSettings(); showNotice(`Snapshot profile ${id ? 'updated' : 'saved'}.`); }
    catch (error) { showNotice(error.message, true); }
  }
  async function checkComparisonCompatibility() {
    const button = $('#checkComparisonButton'); const preview = $('#comparisonPreview');
    button.disabled = true; button.textContent = 'Checking…';
    try {
      const result = await json('/snapshots/compare-check', { method: 'POST', body: JSON.stringify(profileSelectionBody()) });
      preview.classList.remove('hidden'); preview.classList.toggle('is-ready', result.compatible); preview.classList.toggle('is-blocked', !result.compatible);
      preview.innerHTML = `<div class="comparison-result-head"><div><p class="eyebrow">COMPARE READINESS</p><h3>${result.compatible ? 'Ready to compare' : 'Comparison blocked'}</h3><p>${escapeHtml(result.reason)}</p></div><span class="compatibility-badge ${result.compatible ? 'ready' : 'blocked'}">${result.compatible ? 'MATCH' : 'CHECK'}</span></div><div class="table-scroll"><table><thead><tr><th>ENVIRONMENT</th><th>NODE ARCHITECTURE</th><th>NODES</th><th>WORKLOADS</th><th>PODS</th><th>CONTAINERS</th><th>LAST REFRESH</th></tr></thead><tbody>${result.environments.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.architectures.join(', ') || 'Not collected')}</td><td>${item.nodeCount ?? '—'}</td><td>${item.workloadCount}</td><td>${item.podCount}</td><td>${item.containerCount}</td><td>${escapeHtml(formatDate(item.lastCollectedAt))}</td></tr>`).join('')}</tbody></table></div><p class="muted">Comparison requires matching node architectures, workload/container sets, and pod replica counts. Refresh each environment first if its displayed counts are stale. Production environments with a different shape remain available for snapshots and exports.</p>`;
    } catch (error) { preview.classList.remove('hidden'); preview.classList.add('is-blocked'); preview.textContent = error.message; }
    finally { button.disabled = false; button.textContent = 'Check compare compatibility'; }
  }
  async function saveMailSettings(event) {
    event.preventDefault(); const form = $('#mailSettingsForm');
    const body = { smtpHost: form.elements.smtpHost.value.trim(), smtpPort: Number(form.elements.smtpPort.value), username: form.elements.username.value.trim(), fromAddress: form.elements.fromAddress.value.trim(), defaultRecipients: form.elements.defaultRecipients.value.trim(), secure: form.elements.secure.checked };
    if (form.elements.password.value) body.password = form.elements.password.value;
    try { await json('/snapshots/mail', { method: 'PUT', body: JSON.stringify(body) }); form.elements.password.value = ''; await loadSnapshotSettings(); showNotice('Email settings saved.'); }
    catch (error) { showNotice(error.message, true); }
  }
  async function sendTestMail() {
    try { await json('/snapshots/mail/test', { method: 'POST', body: JSON.stringify({ to: $('#mailTestRecipient').value.trim() }) }); showNotice('Test email sent.'); }
    catch (error) { showNotice(error.message, true); }
  }
  async function takeSnapshotNow() {
    if (selected()?.deletedAt) return showNotice('Restore this environment before taking a snapshot.', true);
    const button = $('#snapshotNowButton'); button.disabled = true; button.textContent = 'Capturing…';
    const body = { environmentIds: state.selectedId && state.selectedId !== ALL_ENVIRONMENTS ? [state.selectedId] : [], namespacePatterns: state.namespaceFilter ? [state.namespaceFilter] : ['*'], workloadPatterns: ['*'] };
    try { const result = await json('/snapshots/capture', { method: 'POST', body: JSON.stringify(body) }); showNotice(`Snapshot complete: ${result.snapshotComponents} components recorded across ${result.succeeded}/${result.environments} environments.${result.emailSent ? ' Email sent.' : ''}`, result.failed > 0); }
    catch (error) { showNotice(error.message, true); }
    finally { button.disabled = false; button.textContent = 'Take snapshot'; }
  }
  function setPage(page) {
    const settings = page === 'settings';
    if (!$('#wallboardView').classList.contains('hidden')) closeWallboard(false);
    $('#overviewPage').classList.toggle('hidden', settings); $('#settingsPage').classList.toggle('hidden', !settings);
    document.querySelectorAll('.nav-link').forEach((link) => link.classList.toggle('active', link.hash === (settings ? '#settings' : '#overview')));
    if (settings) {
      const sectionFromHash = location.hash.startsWith('#settings/') ? location.hash.slice('#settings/'.length) : null;
      showSettingsSection(sectionFromHash || state.settingsSection, false);
    }
  }
  function showSettingsSection(section, updateHash = true) {
    const canOpen = { environments: can('overview:read'), users: can('users:manage'), snapshots: can('snapshots:manage'), email: can('snapshots:manage') };
    const requested = canOpen[section] ? section : ['environments', 'users', 'snapshots', 'email'].find((item) => canOpen[item]);
    if (!requested) return;
    state.settingsSection = requested;
    const pageIds = { environments: 'settingsEnvironmentsPage', users: 'settingsUsersPage', snapshots: 'settingsSnapshotsPage', email: 'settingsEmailPage' };
    for (const [key, id] of Object.entries(pageIds)) $(`#${id}`).classList.toggle('hidden', key !== requested);
    document.querySelectorAll('[data-settings-section]').forEach((link) => link.classList.toggle('active', link.dataset.settingsSection === requested));
    const titles = { environments: ['Environment settings', 'Manage cluster connections and archived environments.'], users: ['Users and roles', 'Create accounts and assign least-privilege roles.'], snapshots: ['Snapshot settings', 'Configure saved selections, schedules, and comparisons.'], email: ['Email delivery', 'Configure SMTP and choose snapshot report recipients.'] };
    $('#settingsPageTitle').textContent = titles[requested][0]; $('#settingsPageDescription').textContent = titles[requested][1];
    $('#settingsAddEnvironment').classList.toggle('hidden', requested !== 'environments' || !can('environment:manage'));
    if (updateHash && location.hash !== `#settings/${requested}`) history.replaceState(null, '', `#settings/${requested}`);
    renderSettings();
  }
  async function loadEnvironments(preferredId) {
    try {
      const [active, archived] = await Promise.all([json('/environments'), can('environment:manage') ? json('/environments/archived') : Promise.resolve([])]);
      state.environments = active; state.archivedEnvironments = archived;
      state.selectedEnvironmentIds = state.selectedEnvironmentIds.filter((id) => active.some((env) => env.id === id));
      const exists = (id) => state.environments.some((env) => env.id === id) || state.archivedEnvironments.some((env) => env.id === id);
      if (preferredId && exists(preferredId)) state.selectedId = preferredId;
      else if (!state.selectedId || (state.selectedId !== ALL_ENVIRONMENTS && !exists(state.selectedId))) state.selectedId = state.environments[0]?.id || null;
      const archivedSelection = Boolean(selected()?.deletedAt);
      $('#refreshButton').disabled = archivedSelection || !selected(); $('#testConnectionButton').disabled = archivedSelection || !selected(); $('#editEnvironmentButton').disabled = archivedSelection || !selected(); $('#snapshotNowButton').disabled = archivedSelection || (!selected() && state.selectedId !== ALL_ENVIRONMENTS);
      renderEnvironmentList();
      renderSettings();
      if (state.selectedId) await loadComponents(); else renderNoEnvironment();
    } catch (error) { showNotice(error.message, true); }
  }
  function renderNoEnvironment() {
    $('#refreshButton').disabled = true; $('#testConnectionButton').disabled = true; $('#editEnvironmentButton').disabled = true; $('#snapshotNowButton').disabled = true;
    $('#selectedEnvironmentName').textContent = 'Select an environment'; $('#selectedEnvironmentType').textContent = 'ENVIRONMENT / —';
    $('#lastCollection').textContent = '—'; $('#metricComponents').textContent = '—'; $('#metricNamespaces').textContent = '—';
    $('#metricRun').textContent = 'Awaiting data'; $('#metricRunDetail').textContent = 'Add an environment to begin';
    renderClusterFacts(null, null);
    els.componentsBody.innerHTML = '<tr><td colspan="6" class="empty-cell">Add an environment, then run a collection to see component versions.</td></tr>';
    $('#resultCount').textContent = '0 COMPONENTS';
  }
  function updateNamespaceOptions(namespaces) {
    const names = [...new Set(namespaces.map((item) => item.name))].sort((a, b) => a.localeCompare(b));
    const current = state.namespaceFilter || '';
    els.namespaceFilter.innerHTML = '<option value="">All namespaces</option>' + names.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    els.namespaceFilter.value = names.includes(current) ? current : '';
    state.namespaceFilter = els.namespaceFilter.value || null;
  }
  async function selectEnvironment(id) {
    state.selectedId = id; state.selectedRun = null; state.namespaceFilter = null;
    const archived = Boolean(selected()?.deletedAt);
    $('#refreshButton').disabled = archived; $('#testConnectionButton').disabled = archived; $('#editEnvironmentButton').disabled = archived; $('#snapshotNowButton').disabled = archived;
    $('#refreshButton').title = archived ? 'Restore this environment before collecting' : '';
    $('#testConnectionButton').title = archived ? 'Restore this environment before testing' : '';
    $('#editEnvironmentButton').title = archived ? 'Restore this environment before editing' : '';
    if (id === ALL_ENVIRONMENTS) { state.dataView = 'namespaces'; $('#namespacesTab').classList.add('active'); $('#workloadsTab').classList.remove('active'); }
    $('#workloadsTab').disabled = id === ALL_ENVIRONMENTS; renderEnvironmentList(); await loadComponents();
  }
  async function loadComponents() {
    if (state.selectedId === ALL_ENVIRONMENTS) {
      state.selectedRun = null; $('#selectedEnvironmentName').textContent = 'All environments'; $('#selectedEnvironmentType').textContent = 'GLOBAL / NAMESPACE INVENTORY';
      $('#lastCollection').textContent = 'Multiple environments'; $('#metricRun').textContent = 'Per environment'; $('#metricRunDetail').textContent = 'See each connection status in Settings'; $('#metricComponents').textContent = '—';
      renderClusterFacts(null, null, true);
      const query = new URLSearchParams(); if (els.search.value.trim()) query.set('search', els.search.value.trim());
      try {
        const [rows, allRows] = await Promise.all([json(`/environments/namespaces?${query}`), json('/environments/namespaces')]);
        updateNamespaceOptions(allRows); state.components = rows.filter((row) => !state.namespaceFilter || row.name === state.namespaceFilter); state.namespaceCount = allRows.length; renderComponents();
      }
      catch (error) { els.componentsBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${escapeHtml(error.message)}</td></tr>`; }
      return;
    }
    const env = selected(); if (!env) return renderNoEnvironment();
    const archived = Boolean(env.deletedAt);
    $('#selectedEnvironmentName').textContent = env.name; $('#selectedEnvironmentType').textContent = `ENVIRONMENT / ${env.type}${archived ? ' · ARCHIVED' : ''}`;
    const run = env.runs?.[0]; state.selectedRun = run || null; updateRunSummary(run);
    renderClusterFacts(env, run);
    const query = new URLSearchParams(); if (els.search.value.trim()) query.set('search', els.search.value.trim());
    if (state.namespaceFilter) query.set('namespace', state.namespaceFilter);
    $('#searchInput').placeholder = state.dataView === 'namespaces' ? 'Search namespace…' : 'Search application, workload, namespace…';
    els.componentsBody.innerHTML = '<tr><td colspan="5" class="empty-cell">Loading collected components…</td></tr>';
    try {
      if (state.dataView === 'namespaces') {
        const [rows, allRows] = await Promise.all([json(`/environments/${encodeURIComponent(env.id)}/namespaces?${query}`), json(`/environments/${encodeURIComponent(env.id)}/namespaces`)]);
        updateNamespaceOptions(allRows); state.components = rows.filter((row) => !state.namespaceFilter || row.name === state.namespaceFilter); state.namespaceCount = allRows.length;
      } else {
        updateNamespaceOptions(await json(`/environments/${encodeURIComponent(env.id)}/namespaces`));
        if (state.namespaceFilter) query.set('namespace', state.namespaceFilter);
        const [components, namespaces] = await Promise.all([
          json(`/environments/${encodeURIComponent(env.id)}/components?${query}`),
          json(`/environments/${encodeURIComponent(env.id)}/namespaces`),
        ]);
        state.components = components; state.namespaceCount = namespaces.length;
      }
      renderComponents();
    } catch (error) { els.componentsBody.innerHTML = `<tr><td colspan="5" class="empty-cell">${escapeHtml(error.message)}</td></tr>`; }
  }
  function openWallboard(updateHash = true) {
    if (!can('overview:read')) return;
    $('#overviewPage').classList.add('hidden'); $('#settingsPage').classList.add('hidden'); $('#wallboardView').classList.remove('hidden'); document.body.classList.add('wallboard-active');
    const select = $('#wallboardEnvironment'); const current = select.value;
    select.innerHTML = '<option value="__all__">All environments</option>' + state.environments.map((env) => `<option value="${escapeHtml(env.id)}">${escapeHtml(env.name)} (${escapeHtml(env.type)})</option>`).join('');
    select.value = current && (current === '__all__' || state.environments.some((env) => env.id === current)) ? current : '__all__';
    if (updateHash && location.hash !== '#display') history.replaceState(null, '', '#display');
    void loadWallboardData();
    clearInterval(state.wallboardTimer); state.wallboardTimer = setInterval(() => void loadWallboardData(), 60_000);
  }
  function closeWallboard(updateHash = true) {
    clearInterval(state.wallboardTimer); state.wallboardTimer = null;
    $('#wallboardView').classList.add('hidden'); document.body.classList.remove('wallboard-active');
    $('#overviewPage').classList.remove('hidden');
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    $('#wallboardFullscreen').textContent = '⛶ Full screen';
    if (updateHash && location.hash === '#display') history.replaceState(null, '', '#overview');
  }
  async function loadWallboardData() {
    if (state.wallboardLoading) return;
    state.wallboardLoading = true; $('#wallboardRefreshState').textContent = 'UPDATING'; $('#wallboardReload').disabled = true;
    try {
      const responses = await Promise.allSettled(state.environments.map(async (env) => {
        const components = await json(`/environments/${encodeURIComponent(env.id)}/components`);
        return components.map((item) => ({ ...item, environmentId: env.id, environmentName: env.name, environmentType: env.type }));
      }));
      const errors = responses.filter((item) => item.status === 'rejected').length;
      state.wallboardRows = responses.flatMap((item) => item.status === 'fulfilled' ? item.value : []);
      renderWallboard(); $('#wallboardUpdated').textContent = `Last loaded ${formatDate(new Date())}${errors ? ` · ${errors} environment request${errors === 1 ? '' : 's'} failed` : ''}`;
      $('#wallboardRefreshState').textContent = errors ? 'PARTIAL DATA' : 'AUTO RELOAD · 60 SEC';
    } catch (error) {
      $('#wallboardBody').innerHTML = `<tr><td colspan="7" class="empty-cell">${escapeHtml(error.message)}</td></tr>`; $('#wallboardRefreshState').textContent = 'LOAD FAILED';
    } finally { state.wallboardLoading = false; $('#wallboardReload').disabled = false; }
  }
  function renderWallboard() {
    const environmentId = $('#wallboardEnvironment').value;
    const environmentRows = state.wallboardRows.filter((item) => environmentId === '__all__' || item.environmentId === environmentId);
    const namespaceSelect = $('#wallboardNamespace'); const previousNamespace = namespaceSelect.value;
    const namespaces = [...new Set(environmentRows.map((item) => item.namespace))].sort((a, b) => a.localeCompare(b));
    namespaceSelect.innerHTML = '<option value="">All namespaces</option>' + namespaces.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    namespaceSelect.value = namespaces.includes(previousNamespace) ? previousNamespace : '';
    const needle = $('#wallboardSearch').value.trim().toLowerCase();
    const rows = environmentRows.filter((item) => (!namespaceSelect.value || item.namespace === namespaceSelect.value) && (!needle || [item.environmentName, item.namespace, item.app, item.workload, item.workloadKind, item.container, item.image, item.tag, item.digest].some((value) => String(value ?? '').toLowerCase().includes(needle))));
    const environmentCount = environmentId === '__all__' ? state.environments.length : (state.environments.some((env) => env.id === environmentId) ? 1 : 0);
    const namespaceKeys = new Set(rows.map((item) => `${item.environmentId}\0${item.namespace}`));
    const workloadPods = new Map();
    for (const item of rows) workloadPods.set(`${item.environmentId}\0${item.namespace}\0${item.workloadKind}\0${item.workload}`, Math.max(workloadPods.get(`${item.environmentId}\0${item.namespace}\0${item.workloadKind}\0${item.workload}`) || 0, item.podCount || 1));
    $('#wallboardEnvironmentCount').textContent = String(environmentCount).padStart(2, '0'); $('#wallboardNamespaceCount').textContent = String(namespaceKeys.size).padStart(2, '0'); $('#wallboardWorkloadCount').textContent = String(workloadPods.size).padStart(2, '0'); $('#wallboardContainerCount').textContent = String(rows.length).padStart(2, '0'); $('#wallboardPodCount').textContent = String([...workloadPods.values()].reduce((sum, count) => sum + count, 0)).padStart(2, '0');
    rows.sort((a, b) => a.environmentName.localeCompare(b.environmentName) || a.namespace.localeCompare(b.namespace) || a.workload.localeCompare(b.workload) || a.container.localeCompare(b.container));
    $('#wallboardBody').innerHTML = rows.length ? rows.map((item) => `<tr><td><strong>${escapeHtml(item.environmentName)}</strong><small>${escapeHtml(item.environmentType)}</small></td><td>${escapeHtml(item.namespace)}</td><td><strong>${escapeHtml(item.app || item.workload)}</strong><small>${escapeHtml(item.workloadKind)} · ${escapeHtml(item.container)}</small></td><td class="wallboard-image" title="${escapeHtml(item.image)}">${escapeHtml(item.image)}</td><td>${escapeHtml(item.tag || '—')}${item.digest ? `<small>${escapeHtml(item.digest)}</small>` : ''}</td><td>${item.podCount ?? 1}</td><td>${escapeHtml(formatDate(item.collectedAt))}</td></tr>`).join('') : '<tr><td colspan="7" class="empty-cell">No workloads match this display. Choose another environment or namespace, or refresh the environment from Overview.</td></tr>';
  }
  async function openWallboardExport(source = 'overview', initialOption) {
    wallboardExportSource = source;
    const onDisplay = source === 'display';
    const defaultEnvironmentId = onDisplay ? $('#wallboardEnvironment').value : state.selectedId === ALL_ENVIRONMENTS ? '__all__' : state.selectedId;
    const hasSidebarSelection = state.selectedEnvironmentIds.length > 0;
    const insideEnvironment = defaultEnvironmentId && defaultEnvironmentId !== '__all__' && !hasSidebarSelection;
    const typeSelect = $('#wallboardExportType');
    if (insideEnvironment) {
      const env = state.environments.find((item) => item.id === defaultEnvironmentId);
      typeSelect.innerHTML = `${onDisplay ? '<option value="display_current">Current Display view · keep its filters</option>' : ''}<option value="inventory_env">All workloads and container versions · ${escapeHtml(env?.name || 'environment')}</option><option value="namespaces_env">Namespace inventory · ${escapeHtml(env?.name || 'environment')}</option><option value="custom_env">Select namespaces and workloads / Pods · ${escapeHtml(env?.name || 'environment')}</option><option value="general_env">General details · choose categories · ${escapeHtml(env?.name || 'environment')}</option>`;
      typeSelect.value = initialOption || (!onDisplay && state.dataView === 'namespaces' ? 'namespaces_env' : onDisplay ? 'display_current' : 'inventory_env');
    } else {
      typeSelect.innerHTML = `${onDisplay ? '<option value="display_current">Current Display view · keep its filters</option>' : ''}<option value="inventory_all">Workloads and container versions · all environments</option><option value="namespaces_all">Namespace inventory · all environments</option><option value="inventory_selected">Workloads and container versions · choose environments</option><option value="namespaces_selected">Namespace inventory · choose environments</option><option value="comparison_selected">Compare selected environments</option><option value="general_all">General details · all environments</option><option value="general_selected">General details · choose environments</option>`;
      typeSelect.value = initialOption || (onDisplay ? 'display_current' : state.dataView === 'namespaces' ? 'namespaces_all' : 'inventory_all');
    }
    $('#wallboardExportEnvironmentSection').classList.add('hidden');
    const preselectedEnvironmentIds = hasSidebarSelection ? state.selectedEnvironmentIds : insideEnvironment ? [defaultEnvironmentId] : [];
    $('#wallboardExportEnvironments').innerHTML = state.environments.map((env) => `<option value="${escapeHtml(env.id)}" ${preselectedEnvironmentIds.includes(env.id) ? 'selected' : ''}>${escapeHtml(env.name)} (${escapeHtml(env.type)})</option>`).join('');
    $('#wallboardExportEnvironmentSearch').value = ''; $('#wallboardExportNamespaceSearch').value = ''; $('#wallboardExportResourceSearch').value = '';
    $('#wallboardExportScope').textContent = hasSidebarSelection ? `Selected from Environments: ${state.environments.filter((item) => state.selectedEnvironmentIds.includes(item.id)).map((item) => item.name).join(', ')}. Change the selected environments below if needed.` : insideEnvironment ? `Current environment: ${state.environments.find((item) => item.id === defaultEnvironmentId)?.name || 'selected environment'}. Choose a preset or narrow it to namespaces and workloads / Pods.` : 'Choose an explicit all-environment report or select several environments for the same report.';
    let sourceRows;
    if (onDisplay) sourceRows = state.wallboardRows.filter((item) => hasSidebarSelection ? state.selectedEnvironmentIds.includes(item.environmentId) : defaultEnvironmentId === '__all__' || item.environmentId === defaultEnvironmentId);
    else if (hasSidebarSelection) {
      try {
        const rows = await Promise.all(state.selectedEnvironmentIds.map((id) => json(`/environments/${encodeURIComponent(id)}/components`)));
        sourceRows = rows.flatMap((items, index) => items.map((item) => ({ ...item, environmentId: state.selectedEnvironmentIds[index] })));
      } catch (error) { showNotice(`Could not load selected export choices: ${error.message}`, true); return; }
    } else if (insideEnvironment) {
      try { sourceRows = (await json(`/environments/${encodeURIComponent(defaultEnvironmentId)}/components`)).map((item) => ({ ...item, environmentId: defaultEnvironmentId })); }
      catch (error) { showNotice(`Could not load export choices: ${error.message}`, true); return; }
    } else sourceRows = state.components.map((item) => ({ ...item, environmentId: state.selectedId }));
    wallboardExportRows = sourceRows;
    $('#wallboardExportNamespaces').innerHTML = [...new Set(sourceRows.map((row) => row.namespace))].sort().map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    renderWallboardExportResources(sourceRows);
    $('#wallboardExportColumns').innerHTML = wallboardExportColumns.map(([key, label]) => `<label class="wallboard-export-choice"><input type="checkbox" name="columns" value="${key}" checked /><span>${label}</span></label>`).join('');
    $('#wallboardGeneralCategories').innerHTML = generalExportGroups.map(([key, label, description]) => `<label class="wallboard-export-choice"><input type="checkbox" name="generalGroups" value="${key}" checked /><span><strong>${label}</strong><small>${description}</small></span></label>`).join('');
    if (initialOption && [...typeSelect.options].some((item) => item.value === initialOption)) typeSelect.value = initialOption;
    updateWallboardExportType();
    $('#wallboardExportError').textContent = '';
    $('#wallboardExportDialog').showModal();
  }
  function showExportMenu(source, anchor) {
    const menu = $('#exportMenu');
    if (!menu.classList.contains('hidden') && menu.dataset.source === source) { closeExportMenu(); return; }
    wallboardExportSource = source;
    const environmentId = source === 'display' ? $('#wallboardEnvironment').value : state.selectedId;
    const hasSidebarSelection = state.selectedEnvironmentIds.length > 0;
    const insideEnvironment = environmentId && environmentId !== ALL_ENVIRONMENTS && !hasSidebarSelection;
    const env = state.environments.find((item) => item.id === environmentId);
    const label = env?.name || 'this cluster';
    const menuSection = (title, items) => `<div class="export-menu-heading">${title}</div>${items.map(([action, text]) => `<button type="button" role="menuitem" data-export-action="${action}">${escapeHtml(text)}</button>`).join('')}`;
    const menuContent = insideEnvironment
      ? `${source === 'display' ? menuSection('Current view', [['display-current', 'Export current view and filters']]) : ''}${menuSection('Inventory', [['cluster-inventory', `Workloads & versions · ${label}`], ['cluster-namespaces', `Namespace inventory · ${label}`], ['cluster-custom', 'Select namespaces / workloads / Pods…']])}${menuSection('General details', [['cluster-general', `General categories · ${label}…`]])}`
      : `${hasSidebarSelection ? menuSection('Sidebar selection', [['sidebar-inventory', `Workloads & versions · ${state.selectedEnvironmentIds.length} selected`], ['sidebar-general', `General details · ${state.selectedEnvironmentIds.length} selected`]]) : ''}${source === 'display' ? menuSection('Current view', [['display-current', 'Export current Display view']]) : ''}${menuSection('Inventory', [['all-inventory', 'Workloads & versions · all environments'], ['all-namespaces', 'Namespaces · all environments'], ['selected-environments', 'Choose environments…'], ['compare-environments', 'Compare selected environments…']])}${menuSection('General details', [['all-general', 'General categories · all environments'], ['selected-general', 'General categories · choose environments…']])}`;
    const saved = loadExportPresets();
    menu.innerHTML = menuContent + (saved.length ? `<div class="export-menu-heading">Saved exports</div>${saved.map((preset, index) => `<div class="export-menu-saved-row"><button type="button" role="menuitem" data-export-preset="${index}">${escapeHtml(preset.name)}</button><button type="button" data-export-delete="${index}" aria-label="Delete ${escapeHtml(preset.name)}">×</button></div>`).join('')}` : '');
    const rect = anchor.getBoundingClientRect();
    menu.style.top = '8px'; menu.style.left = '8px'; menu.style.maxHeight = '';
    menu.dataset.source = source; menu.classList.remove('hidden'); anchor.setAttribute('aria-expanded', 'true');
    const menuHeight = menu.getBoundingClientRect().height;
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 12);
    const spaceAbove = Math.max(0, rect.top - 12);
    const placeAbove = menuHeight > spaceBelow && spaceAbove > spaceBelow;
    const availableHeight = Math.max(120, placeAbove ? spaceAbove : spaceBelow);
    menu.style.maxHeight = `${availableHeight}px`;
    const renderedHeight = Math.min(menuHeight, availableHeight);
    const top = placeAbove ? Math.max(8, rect.top - renderedHeight - 6) : Math.min(rect.bottom + 6, window.innerHeight - renderedHeight - 8);
    const menuWidth = menu.getBoundingClientRect().width;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    menu.style.top = `${top}px`; menu.style.left = `${left}px`;
  }
  function closeExportMenu() {
    $('#exportMenu').classList.add('hidden');
    $('#exportButton').setAttribute('aria-expanded', 'false'); $('#wallboardExportButton').setAttribute('aria-expanded', 'false');
  }
  async function runQuickExport(reportType, environmentIds, currentDisplay = false) {
    const body = { reportType, environmentIds, namespace: currentDisplay ? ($('#wallboardNamespace').value || undefined) : undefined, search: currentDisplay ? ($('#wallboardSearch').value.trim() || undefined) : undefined, columns: reportType === 'inventory' ? wallboardExportColumns.map(([key]) => key) : [] };
    try {
      const preview = await json('/environments/export-preview', { method: 'POST', body: JSON.stringify(body) });
      if (!confirmExportScope(preview, reportType)) return;
      const response = await api('/environments/export-configured.xlsx', { method: 'POST', body: JSON.stringify(body) });
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `version-tracker-${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      if (currentDisplay) $('#wallboardRefreshState').textContent = `EXPORTED ${preview.componentCount} ROWS · ${preview.environmentCount} ENVS`; else showNotice(`Excel downloaded: ${preview.componentCount} component rows from ${preview.environmentCount} environment(s).`);
    } catch (error) { if (currentDisplay) $('#wallboardRefreshState').textContent = `EXPORT FAILED: ${error.message}`; else showNotice(error.message, true); }
  }
  function confirmExportScope(preview, reportType) {
    if (!preview.environmentCount) { window.alert('No active environments match this export.'); return false; }
    const names = preview.environments.map((item) => `${item.name} (${item.componentCount} rows · ${item.status})`).join('\n');
    const empty = preview.emptyEnvironments.length ? `\nNo collected components: ${preview.emptyEnvironments.join(', ')}` : '';
    const comparisonNote = reportType === 'comparison' && preview.environmentCount < 2 ? '\nSelect at least two active environments to compare.' : '';
    const recordSummary = reportType === 'general' ? `${preview.environmentCount} general environment summary row(s)` : `${preview.componentCount} matching component rows across ${preview.namespaceCount} namespace(s)`;
    return window.confirm(`Export scope\n\n${preview.environmentCount} environment(s)\n${recordSummary}\n\n${names}${empty}${comparisonNote}\n\nContinue?`);
  }
  function handleExportMenuAction(action) {
    const source = $('#exportMenu').dataset.source;
    const environmentId = source === 'display' ? $('#wallboardEnvironment').value : state.selectedId;
    closeExportMenu();
    if (action === 'selected-environments') { openWallboardExport(source, 'inventory_selected'); return; }
    if (action === 'selected-general') { openWallboardExport(source, 'general_selected'); return; }
    if (action === 'sidebar-inventory') { openWallboardExport(source, 'inventory_selected'); return; }
    if (action === 'sidebar-general') { openWallboardExport(source, 'general_selected'); return; }
    if (action === 'compare-environments') { openWallboardExport(source, 'comparison_selected'); return; }
    if (action === 'cluster-custom') { openWallboardExport(source, 'custom_env'); return; }
    if (action === 'cluster-general') { openWallboardExport(source, 'general_env'); return; }
    if (action === 'display-current') { void runQuickExport('inventory', environmentId === '__all__' ? [] : [environmentId], true); return; }
    if (action === 'all-general') { openWallboardExport(source, 'general_all'); return; }
    const reportType = action.endsWith('general') ? 'general' : action.endsWith('namespaces') ? 'namespaces' : 'inventory';
    const ids = action.startsWith('all-') ? [] : environmentId && environmentId !== ALL_ENVIRONMENTS ? [environmentId] : [];
    void runQuickExport(reportType, ids);
  }
  function loadExportPresets() {
    try { const value = JSON.parse(localStorage.getItem('vt_export_presets') || '[]'); return Array.isArray(value) ? value : []; } catch { return []; }
  }
  function selectedGeneralColumns() {
    const groups = [...$('#wallboardGeneralCategories').querySelectorAll('input[name="generalGroups"]:checked')].map((input) => input.value);
    return [...new Set(groups.flatMap((group) => generalExportColumns[group] || []))];
  }
  function saveCurrentExportPreset() {
    const name = window.prompt('Name this saved export selection:');
    if (!name?.trim()) return;
    const option = $('#wallboardExportType').value;
    const reportType = option.startsWith('general') ? 'general' : option.startsWith('namespaces') ? 'namespaces' : option.startsWith('comparison') ? 'comparison' : 'inventory';
    const pickedEnvironments = [...$('#wallboardExportEnvironments').selectedOptions].map((item) => item.value);
    const environmentId = wallboardExportSource === 'display' ? $('#wallboardEnvironment').value : state.selectedId;
    const envIds = option.endsWith('_all') ? [] : option.endsWith('_selected') ? pickedEnvironments : environmentId && environmentId !== ALL_ENVIRONMENTS ? [environmentId] : [];
    const namespaces = [...$('#wallboardExportNamespaces').selectedOptions].map((item) => item.value);
    const resources = [...$('#wallboardExportResources').selectedOptions].map((item) => JSON.parse(item.value)).map(([namespace, workloadKind, workload]) => ({ namespace, workloadKind, workload }));
    const preset = { name: name.trim(), body: { reportType, environmentIds: envIds, namespaces: option === 'custom_env' && namespaces.length ? namespaces : undefined, resources: option === 'custom_env' && resources.length ? resources : undefined, namespace: option === 'display_current' ? ($('#wallboardNamespace').value || undefined) : undefined, search: option === 'display_current' ? ($('#wallboardSearch').value.trim() || undefined) : undefined, columns: reportType === 'inventory' ? [...$('#wallboardExportColumns').querySelectorAll('input:checked')].map((input) => input.value) : [], generalColumns: reportType === 'general' ? selectedGeneralColumns() : undefined } };
    const presets = loadExportPresets(); presets.unshift(preset); localStorage.setItem('vt_export_presets', JSON.stringify(presets.slice(0, 20)));
    $('#wallboardExportScope').textContent = `Saved “${preset.name}”. It is now available from the Export Excel menu.`;
  }
  async function runSavedExport(index) {
    const preset = loadExportPresets()[index]; if (!preset) return;
    try {
      const preview = await json('/environments/export-preview', { method: 'POST', body: JSON.stringify(preset.body) });
      if (!confirmExportScope(preview, preset.body.reportType)) return;
      const response = await api('/environments/export-configured.xlsx', { method: 'POST', body: JSON.stringify(preset.body) });
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `version-tracker-${preset.body.reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
      showNotice(`Saved export “${preset.name}” downloaded: ${preview.componentCount} rows from ${preview.environmentCount} environment(s).`);
    } catch (error) { showNotice(error.message, true); }
  }
  function renderWallboardExportResources(sourceRows) {
    const namespaces = [...$('#wallboardExportNamespaces').selectedOptions].map((option) => option.value);
    const selectedKeys = new Set([...$('#wallboardExportResources').selectedOptions].map((option) => option.value));
    const workloads = new Map();
    for (const row of sourceRows.filter((item) => namespaces.includes(item.namespace))) {
      const key = JSON.stringify([row.namespace, row.workloadKind, row.workload]);
      const item = workloads.get(key) || { namespace: row.namespace, kind: row.workloadKind, workload: row.workload, containers: new Set() };
      item.containers.add(row.container); workloads.set(key, item);
    }
    $('#wallboardExportResources').innerHTML = [...workloads.entries()].map(([key, item]) => `<option value="${escapeHtml(key)}" ${selectedKeys.has(key) ? 'selected' : ''}>${escapeHtml(item.kind)} · ${escapeHtml(item.workload)} (${item.containers.size} container${item.containers.size === 1 ? '' : 's'})</option>`).join('');
    filterExportOptions($('#wallboardExportResources'), $('#wallboardExportResourceSearch').value);
  }
  function filterExportOptions(select, search) {
    const needle = search.trim().toLowerCase();
    for (const option of select.options) option.hidden = Boolean(needle) && !option.textContent.toLowerCase().includes(needle);
  }
  function updateWallboardExportType() {
    const value = $('#wallboardExportType').value;
    const custom = value === 'custom_env';
    const selected = value.endsWith('_selected');
    const inventory = value.startsWith('inventory') || value === 'custom_env' || value === 'display_current';
    const general = value.startsWith('general');
    $('#wallboardExportColumnSection').classList.toggle('hidden', !inventory);
    $('#wallboardExportGeneralSection').classList.toggle('hidden', !general);
    $('#wallboardExportEnvironmentSection').classList.toggle('hidden', !selected);
    $('#wallboardExportCustomSection').classList.toggle('hidden', !custom);
  }
  async function exportWallboardView(event) {
    event.preventDefault();
    const option = $('#wallboardExportType').value;
    const reportType = option.startsWith('general') ? 'general' : option.startsWith('namespaces') ? 'namespaces' : option.startsWith('comparison') ? 'comparison' : 'inventory';
    const columns = [...$('#wallboardExportColumns').querySelectorAll('input[name="columns"]:checked')].map((input) => input.value);
    if (reportType === 'inventory' && !columns.length) { $('#wallboardExportError').textContent = 'Select at least one column to export.'; return; }
    const selectedEnvironmentIds = [...$('#wallboardExportEnvironments').selectedOptions].map((option) => option.value);
    if (option.endsWith('_selected') && !selectedEnvironmentIds.length) { $('#wallboardExportError').textContent = 'Select at least one environment.'; return; }
    if (reportType === 'comparison' && selectedEnvironmentIds.length < 2) { $('#wallboardExportError').textContent = 'Choose at least two environments to compare.'; return; }
    const environmentId = wallboardExportSource === 'display' ? $('#wallboardEnvironment').value : state.selectedId;
    const selectedNamespaces = [...$('#wallboardExportNamespaces').selectedOptions].map((item) => item.value);
    if (option === 'custom_env' && !selectedNamespaces.length) { $('#wallboardExportError').textContent = 'Select at least one namespace first.'; return; }
    const resources = [...$('#wallboardExportResources').selectedOptions].map((item) => JSON.parse(item.value)).map(([namespace, workloadKind, workload]) => ({ namespace, workloadKind, workload }));
    const environmentIds = option.endsWith('_all') ? [] : option.endsWith('_selected') ? selectedEnvironmentIds : environmentId && environmentId !== ALL_ENVIRONMENTS ? [environmentId] : [];
    const generalColumns = reportType === 'general' ? selectedGeneralColumns() : undefined;
    if (reportType === 'general' && !generalColumns.length) { $('#wallboardExportError').textContent = 'Select at least one general information category.'; return; }
    const body = { reportType, environmentIds, namespaces: option === 'custom_env' ? selectedNamespaces : undefined, resources: option === 'custom_env' && resources.length ? resources : undefined, namespace: option === 'display_current' ? ($('#wallboardNamespace').value || undefined) : undefined, search: option === 'display_current' ? ($('#wallboardSearch').value.trim() || undefined) : undefined, columns: reportType === 'inventory' ? columns : [], generalColumns };
    const button = $('#wallboardExportSubmit'); button.disabled = true; $('#wallboardExportError').textContent = '';
    try {
      const preview = await json('/environments/export-preview', { method: 'POST', body: JSON.stringify(body) });
      if (!confirmExportScope(preview, reportType)) return;
      const response = await api('/environments/export-configured.xlsx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `version-tracker-${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url); $('#wallboardExportDialog').close(); $('#wallboardRefreshState').textContent = `EXPORTED ${preview.componentCount} ROWS · ${preview.environmentCount} ENVS`;
    } catch (error) { $('#wallboardExportError').textContent = error.message; }
    finally { button.disabled = false; }
  }
  function updateRunSummary(run, refreshResult) {
    $('#lastCollection').textContent = run?.finishedAt ? formatDate(run.finishedAt) : run?.startedAt ? formatDate(run.startedAt) : 'Not collected';
    if (run?.status === 'SUCCEEDED') {
      $('#metricRun').textContent = 'Successful'; $('#metricRunDetail').textContent = `${run.nodeCount ?? '—'} nodes · Kubernetes ${run.kubernetesVersion ?? 'unknown'}`;
    } else if (run?.status === 'FAILED') { $('#metricRun').textContent = 'Failed'; $('#metricRunDetail').textContent = run.error || 'Connection or collection error'; }
    else { $('#metricRun').textContent = 'Awaiting data'; $('#metricRunDetail').textContent = 'Run a collection to populate versions'; }
    if (refreshResult?.namespaces != null) $('#metricNamespaces').textContent = String(refreshResult.namespaces).padStart(2, '0');
    else if (state.namespaceCount != null) $('#metricNamespaces').textContent = String(state.namespaceCount).padStart(2, '0');
    else if (!run) $('#metricNamespaces').textContent = '—';
  }
  function renderClusterFacts(env, run, multiple = false) {
    $('#factKubernetes').textContent = multiple ? 'Multiple' : run?.kubernetesVersion || 'Not collected';
    $('#factKubectl').textContent = multiple ? 'Per environment' : run?.kubectlVersion || 'Not collected';
    $('#factHostOs').textContent = multiple ? 'Per environment' : run?.hostOs || 'Not collected';
    $('#factEksa').textContent = multiple ? 'Per environment' : run?.eksaVersion || 'Not installed on collector host';
    const firstNode = Array.isArray(run?.nodeSummary) ? run.nodeSummary[0] : null;
    $('#factNodes').textContent = multiple ? 'Per environment' : run ? `${run.nodeCount ?? 0}${firstNode?.osImage ? ` · ${firstNode.osImage}` : ''}` : 'Not collected';
  }
  function renderComponents() {
    const scope = $('#clearNamespaceFilter');
    scope.classList.toggle('hidden', state.dataView !== 'workloads' || !state.namespaceFilter);
    $('#namespaceScopeName').textContent = state.namespaceFilter || '';
    if (state.dataView === 'namespaces') {
      $('#metricNamespaces').textContent = String(state.namespaceCount ?? state.components.length).padStart(2, '0');
      $('#resultCount').textContent = `${state.components.length} NAMESPACE${state.components.length === 1 ? '' : 'S'}`;
      $('#exportButton').innerHTML = state.namespaceFilter ? '↓ <span>Export this namespace</span>' : state.selectedId === ALL_ENVIRONMENTS ? '↓ <span>Export all</span>' : '↓ <span>Export inventory</span>';
      if (state.selectedId === ALL_ENVIRONMENTS) document.querySelector('thead').innerHTML = '<tr><th>ENVIRONMENT</th><th>NAMESPACE</th><th>WORKLOADS</th><th>CONTAINERS</th><th>CREATED IN CLUSTER</th></tr>';
      else document.querySelector('thead').innerHTML = '<tr><th>NAMESPACE</th><th>WORKLOADS</th><th>CONTAINERS</th><th>CREATED IN CLUSTER</th><th>LAST DISCOVERED</th></tr>';
      els.componentsBody.innerHTML = state.components.length ? state.components.map((ns) => state.selectedId === ALL_ENVIRONMENTS ? `<tr class="namespace-row" role="button" tabindex="0" title="Open workloads in ${escapeHtml(ns.name)}" data-namespace="${escapeHtml(ns.name)}" data-environment-id="${escapeHtml(ns.environmentId)}"><td><span class="workload-name">${escapeHtml(ns.environment.name)}</span><span class="workload-kind">${escapeHtml(ns.environment.type)}</span></td><td><span class="namespace-cell">${escapeHtml(ns.name)}</span></td><td>${ns.workloadCount}</td><td>${ns.containerCount}</td><td>${escapeHtml(formatDate(ns.createdAt))}</td></tr>` : `<tr class="namespace-row" role="button" tabindex="0" title="Open workloads in ${escapeHtml(ns.name)}" data-namespace="${escapeHtml(ns.name)}"><td><span class="namespace-cell">${escapeHtml(ns.name)}</span></td><td>${ns.workloadCount}</td><td>${ns.containerCount}</td><td>${escapeHtml(formatDate(ns.createdAt))}</td><td>${escapeHtml(formatDate(ns.collectedAt))}</td></tr>`).join('') : '<tr><td colspan="5" class="empty-cell">No namespaces collected yet. Run a refresh for the environment.</td></tr>';
      els.componentsBody.querySelectorAll('.namespace-row').forEach((row) => {
        const open = async () => {
          if (row.dataset.environmentId) { state.selectedId = row.dataset.environmentId; await loadEnvironments(row.dataset.environmentId); }
          state.namespaceFilter = row.dataset.namespace; els.namespaceFilter.value = state.namespaceFilter; state.dataView = 'workloads';
          $('#namespacesTab').classList.remove('active'); $('#workloadsTab').classList.add('active'); $('#workloadsTab').disabled = false;
          await loadComponents();
        };
        row.addEventListener('click', open); row.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
      });
      return;
    }
    document.querySelector('thead').innerHTML = '<tr><th>WORKLOAD / CONTAINER</th><th>NAMESPACE</th><th>IMAGE</th><th>TAG / DIGEST</th><th>COLLECTED</th></tr>';
    $('#exportButton').innerHTML = state.namespaceFilter ? '↓ <span>Export this namespace</span>' : '↓ <span>Export Excel</span>';
    $('#metricNamespaces').textContent = state.namespaceCount == null ? '—' : String(state.namespaceCount).padStart(2, '0');
    $('#metricComponents').textContent = String(state.components.length).padStart(2, '0');
    const workloadCount = new Set(state.components.map((item) => `${item.workloadKind}\0${item.workload}`)).size;
    $('#resultCount').textContent = `${workloadCount} WORKLOAD${workloadCount === 1 ? '' : 'S'} · ${state.components.length} CONTAINERS`;
    updateRunSummary(state.selectedRun);
    if (!state.components.length) {
      els.componentsBody.innerHTML = '<tr><td colspan="5" class="empty-cell">No components match this view. Try another namespace or search term, or refresh the environment.</td></tr>'; return;
    }
    const groups = new Map();
    for (const item of state.components) {
      const key = `${item.namespace}\0${item.workloadKind}\0${item.workload}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    els.componentsBody.innerHTML = [...groups.values()].map((items) => {
      const first = items[0];
      const parent = `<tr class="workload-parent"><td><button type="button" class="workload-history-button" data-history-namespace="${escapeHtml(first.namespace)}" data-history-kind="${escapeHtml(first.workloadKind)}" data-history-workload="${escapeHtml(first.workload)}"><span class="workload-name">${escapeHtml(first.app || first.workload)}</span><span class="workload-kind">${escapeHtml(first.workloadKind)} · ${items.length} container${items.length === 1 ? '' : 's'} · ${first.podCount ?? 1} Pods · View history</span></button></td><td><span class="namespace-cell">${escapeHtml(first.namespace)}</span></td><td></td><td></td><td>${escapeHtml(formatDate(first.collectedAt))}</td></tr>`;
      const children = items.map((item) => `<tr class="container-row"><td><span class="container-child">${escapeHtml(item.container)}</span></td><td></td><td><span class="container-image" title="${escapeHtml(item.image)}">${escapeHtml(item.image)}</span></td><td><span class="image-tag">${escapeHtml(item.tag || '—')}${item.digest ? ` · ${escapeHtml(item.digest)}` : ''}</span></td><td>${escapeHtml(formatDate(item.collectedAt))}</td></tr>`).join('');
      return parent + children;
    }).join('');
    els.componentsBody.querySelectorAll('.workload-history-button').forEach((button) => button.addEventListener('click', () => openWorkloadHistory({ environmentId: state.selectedId, namespace: button.dataset.historyNamespace, workloadKind: button.dataset.historyKind, workload: button.dataset.historyWorkload })));
  }
  async function openWorkloadHistory(target) {
    state.historyTarget = target;
    $('#historyTitle').textContent = target.workload;
    $('#historySubtitle').textContent = `${target.namespace} · ${target.workloadKind}`;
    $('#historyCount').textContent = 'Loading timeline…';
    $('#historyMessage').textContent = '';
    els.historyBody.innerHTML = '<tr><td colspan="7" class="empty-cell">Loading version history…</td></tr>';
    els.historyDialog.showModal();
    const query = new URLSearchParams({ namespace: target.namespace, workloadKind: target.workloadKind, workload: target.workload });
    try {
      const history = await json(`/environments/${encodeURIComponent(target.environmentId)}/components/history?${query}`);
      const collections = new Set(history.map((item) => item.collectionRunId));
      $('#historyCount').textContent = `${collections.size} COLLECTION${collections.size === 1 ? '' : 'S'} · ${history.length} CONTAINER SNAPSHOTS`;
      els.historyBody.innerHTML = history.length ? history.map((item) => `<tr><td>${escapeHtml(formatDate(item.collectedAt))}</td><td>${escapeHtml(item.container)}</td><td>${item.podCount ?? 1}</td><td><span class="container-image">${escapeHtml(item.image)}</span></td><td>${escapeHtml(item.tag || '—')}</td><td>${escapeHtml(item.digest || '—')}</td><td>${escapeHtml(item.collectionRun.status)}</td></tr>`).join('') : '<tr><td colspan="7" class="empty-cell">No saved history is available for this workload yet.</td></tr>';
      $('#historyMessage').textContent = history.length ? 'Each row is the image version seen during a successful collection.' : 'Run Refresh now to record the first version snapshot.';
    } catch (error) {
      $('#historyCount').textContent = 'Timeline unavailable';
      els.historyBody.innerHTML = `<tr><td colspan="7" class="empty-cell">${escapeHtml(error.message)}</td></tr>`;
    }
  }
  async function exportWorkloadTimeline() {
    const target = state.historyTarget; if (!target) return;
    const query = new URLSearchParams({ namespace: target.namespace, workloadKind: target.workloadKind, workload: target.workload });
    try {
      const response = await api(`/environments/${encodeURIComponent(target.environmentId)}/components/history/export.xlsx?${query}`);
      const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = `timeline-${target.workload.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}.xlsx`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    } catch (error) { $('#historyMessage').textContent = error.message; }
  }
  async function refreshEnvironment() {
    if (state.selectedId !== ALL_ENVIRONMENTS && (!selected() || selected()?.deletedAt)) return showNotice('Choose an active environment before collecting.', true);
    const refreshAll = state.selectedId === ALL_ENVIRONMENTS; const env = selected(); if (!env && !refreshAll) { showNotice('Select or add an environment before refreshing.', true); return; }
    const button = $('#refreshButton'); button.disabled = true; button.innerHTML = '<span class="refresh-glyph">↻</span> Collecting…';
    try {
      if (refreshAll) {
        const result = await json('/environments/refresh-all', { method: 'POST' });
        state.selectedId = ALL_ENVIRONMENTS; await loadEnvironments();
        showNotice(`Refresh complete: ${result.succeeded}/${result.environments} environments succeeded; ${result.failed} failed.`, result.failed > 0);
      } else {
        const result = await json(`/environments/${encodeURIComponent(env.id)}/refresh`, { method: 'POST' });
        await loadEnvironments(env.id); updateRunSummary(state.selectedRun, result);
        showNotice(`Collection complete: ${result.components} components found across ${result.namespaces} namespaces.`);
      }
    } catch (error) { showNotice(`Collection failed: ${error.message}`, true); await loadEnvironments(refreshAll ? undefined : env.id); }
    finally { button.disabled = false; button.innerHTML = '<span class="refresh-glyph">↻</span> Refresh now'; }
  }
  async function exportExcel() {
    const query = new URLSearchParams(); if (els.search.value.trim()) query.set('search', els.search.value.trim());
    try {
      let path; let filename;
      if (state.selectedId === ALL_ENVIRONMENTS) { if (state.namespaceFilter) query.set('namespace', state.namespaceFilter); if (state.dataView === 'namespaces') query.set('namespaceInventory', 'true'); path = `/environments/export.xlsx?${query}`; filename = state.namespaceFilter ? `version-tracker-${state.namespaceFilter}.xlsx` : 'version-tracker-all-environments.xlsx'; }
      else {
        const env = selected(); if (!env) return showNotice('Select an environment before exporting.', true);
        if (state.dataView === 'namespaces') { if (state.namespaceFilter) query.set('namespace', state.namespaceFilter); path = `/environments/${encodeURIComponent(env.id)}/namespaces/export.xlsx?${query}`; filename = state.namespaceFilter ? `namespace-${state.namespaceFilter}.xlsx` : `namespaces-${env.name}.xlsx`; }
        else { if (state.namespaceFilter) query.set('namespace', state.namespaceFilter); path = `/environments/${encodeURIComponent(env.id)}/export.xlsx?${query}`; filename = `versions-${env.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}${state.namespaceFilter ? `-${state.namespaceFilter}` : ''}.xlsx`; }
      }
      const response = await api(path); const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    } catch (error) { showNotice(error.message, true); }
  }
  async function exportGeneralExcel() {
    const path = state.selectedId === ALL_ENVIRONMENTS
      ? '/environments/export-general.xlsx'
      : selected() ? `/environments/${encodeURIComponent(state.selectedId)}/export-general.xlsx` : null;
    if (!path) return showNotice('Select an environment before exporting general information.', true);
    try {
      const response = await api(path); const blob = await response.blob(); const url = URL.createObjectURL(blob); const link = document.createElement('a');
      link.href = url; link.download = state.selectedId === ALL_ENVIRONMENTS ? 'version-tracker-general-all-environments.xlsx' : `version-tracker-general-${selected().name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`;
      document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    } catch (error) { showNotice(error.message, true); }
  }
  function openEnvironment(env) {
    state.editingId = env?.id || null; els.environmentForm.reset(); els.environmentFormError.textContent = '';
    state.editingHasCredential = Boolean(env?.hasSavedCredential);
    state.editingOriginalConnectionMode = env?.connectionMode || null;
    $('#environmentDialogTitle').textContent = env ? 'Edit environment' : 'Add environment';
    const form = els.environmentForm;
    if (env) {
      for (const field of ['name', 'type', 'connectionMode', 'host', 'port', 'username', 'kubeconfigPath', 'kubeContext', 'hostKeyFingerprint', 'apiServer', 'caCertificate']) form.elements[field].value = env[field] ?? (field === 'port' ? 22 : field === 'kubeconfigPath' ? '~/.kube/config' : '');
    } else { form.elements.connectionMode.value = 'LOCAL_KUBECONFIG'; form.elements.kubeconfigPath.value = '~/.kube/config'; }
    updateConnectionFields();
    els.environmentDialog.showModal();
  }
  function updateConnectionFields() {
    const mode = els.environmentForm.elements.connectionMode.value;
    const hasCredentialForMode = state.editingHasCredential && state.editingOriginalConnectionMode === mode;
    document.querySelectorAll('[data-connection-modes]').forEach((field) => field.classList.toggle('hidden', !field.dataset.connectionModes.split(/\s+/).includes(mode)));
    const ssh = ['SSH_PASSWORD', 'SSH_PRIVATE_KEY', 'SSH_AGENT'].includes(mode);
    const required = ['host', 'username', 'hostKeyFingerprint', 'password', 'privateKey', 'kubeconfigContent', 'apiServer', 'caCertificate', 'bearerToken', 'clientCertificate', 'clientKey'];
    for (const name of required) els.environmentForm.elements[name].required = false;
    if (ssh) for (const name of ['host', 'username', 'hostKeyFingerprint']) els.environmentForm.elements[name].required = true;
    if (mode === 'SSH_PASSWORD' && !hasCredentialForMode) els.environmentForm.elements.password.required = true;
    if (mode === 'SSH_PRIVATE_KEY' && !hasCredentialForMode) els.environmentForm.elements.privateKey.required = true;
    if (mode === 'KUBECONFIG_CONTENT' && !hasCredentialForMode) els.environmentForm.elements.kubeconfigContent.required = true;
    if (mode === 'DIRECT_API_TOKEN' || mode === 'DIRECT_API_CERT') { els.environmentForm.elements.apiServer.required = true; els.environmentForm.elements.caCertificate.required = true; }
    if (mode === 'DIRECT_API_TOKEN' && !hasCredentialForMode) els.environmentForm.elements.bearerToken.required = true;
    if (mode === 'DIRECT_API_CERT' && !hasCredentialForMode) { els.environmentForm.elements.clientCertificate.required = true; els.environmentForm.elements.clientKey.required = true; }
    const help = { LOCAL_KUBECONFIG: 'Uses kubectl on this app host with the kubeconfig file path and optional context.', KUBECONFIG_CONTENT: 'Stores pasted kubeconfig encrypted and writes a temporary protected file only during collection.', SSH_PASSWORD: 'SSH connects to a remote machine and runs kubectl there.', SSH_PRIVATE_KEY: 'SSH connects with your private key and runs kubectl on the remote machine.', SSH_AGENT: 'Uses the SSH agent available to the application process; pin the remote host fingerprint.', DIRECT_API_TOKEN: 'Connects to the Kubernetes HTTPS API with a bearer token and CA certificate.', DIRECT_API_CERT: 'Connects directly with a client certificate, private key, and CA certificate.', IN_CLUSTER: 'Uses the ServiceAccount token mounted into the application Pod.' };
    $('#connectionModeHelp').textContent = help[mode] || '';
  }
  async function saveEnvironment(event) {
    event.preventDefault(); els.environmentFormError.textContent = '';
    const form = new FormData(els.environmentForm); const body = Object.fromEntries(form.entries());
    body.port = Number(body.port); if (!body.password) delete body.password;
    try {
      const isEdit = Boolean(state.editingId); const path = isEdit ? `/environments/${encodeURIComponent(state.editingId)}` : '/environments';
      const env = await json(path, { method: isEdit ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      els.environmentDialog.close(); await loadEnvironments(env.id); showNotice(`Environment ${isEdit ? 'updated' : 'added'}.`); renderSettings();
    } catch (error) { els.environmentFormError.textContent = error.message; }
  }
  async function testConnection() {
    if (selected()?.deletedAt) return showNotice('Restore this environment before testing the connection.', true);
    const env = selected(); if (!env) return showNotice('Select an environment first.', true);
    const button = $('#testConnectionButton'); button.disabled = true; button.textContent = 'Testing…';
    try { const result = await json(`/environments/${encodeURIComponent(env.id)}/test-connection`, { method: 'POST' }); showNotice(result.success ? `Connection verified · ${result.namespaces} namespaces found. Click Refresh now to collect and display them.` : result.message, !result.success); }
    catch (error) { showNotice(error.message, true); }
    finally { button.disabled = false; button.textContent = 'Test connection'; }
  }
  async function openRules() {
    const env = selected(); if (!env) return showNotice('Select an environment to manage its namespace rules.', true);
    state.rulesEnvironmentId = env.id; $('#rulesDialogTitle').textContent = `${env.name} / namespace rules`; els.rulesFormError.textContent = ''; els.rulesForm.reset();
    await loadRules(); els.rulesDialog.showModal();
  }
  async function loadRules() {
    try {
      const rules = await json(`/environments/${encodeURIComponent(state.rulesEnvironmentId)}/namespace-rules`);
      els.rulesList.innerHTML = rules.length ? rules.map((rule) => `<div class="rule-row"><span class="rule-category">${escapeHtml(rule.category)}</span><span class="rule-pattern">${escapeHtml(rule.pattern)}</span><span class="rule-app">${escapeHtml(rule.appName || '—')}</span><button type="button" class="rule-remove" data-rule-id="${escapeHtml(rule.id)}" aria-label="Delete rule">×</button></div>`).join('') : '<div class="empty-cell">No overrides. Categories are inferred from namespace names.</div>';
      els.rulesList.querySelectorAll('[data-rule-id]').forEach((button) => button.addEventListener('click', async () => {
        try { await json(`/environments/${encodeURIComponent(state.rulesEnvironmentId)}/namespace-rules/${encodeURIComponent(button.dataset.ruleId)}`, { method: 'DELETE' }); await loadRules(); await loadComponents(); }
        catch (error) { els.rulesFormError.textContent = error.message; }
      }));
    } catch (error) { els.rulesList.innerHTML = `<div class="empty-cell">${escapeHtml(error.message)}</div>`; }
  }
  async function addRule(event) {
    event.preventDefault(); els.rulesFormError.textContent = '';
    const form = new FormData(els.rulesForm); const body = Object.fromEntries(form.entries()); if (!body.appName) delete body.appName;
    try { await json(`/environments/${encodeURIComponent(state.rulesEnvironmentId)}/namespace-rules`, { method: 'POST', body: JSON.stringify(body) }); els.rulesForm.elements.pattern.value = ''; els.rulesForm.elements.appName.value = ''; await loadRules(); await loadComponents(); }
    catch (error) { els.rulesFormError.textContent = error.message; }
  }
  function wireEvents() {
    els.loginForm.addEventListener('submit', async (event) => {
      event.preventDefault(); els.loginError.textContent = '';
      const body = Object.fromEntries(new FormData(els.loginForm).entries()); const button = els.loginForm.querySelector('button'); button.disabled = true;
      try { const result = await json('/auth/login', { method: 'POST', body: JSON.stringify(body) }); state.token = result.accessToken; state.user = result.user; localStorage.setItem('vt_token', state.token); localStorage.setItem('vt_user', JSON.stringify(state.user)); setAuthenticated(); if (location.hash.startsWith('#settings')) setPage('settings'); else if (location.hash === '#display') openWallboard(false); }
      catch (error) { els.loginError.textContent = error.message; }
      finally { button.disabled = false; }
    });
    $('#logoutButton').addEventListener('click', signOut); $('#refreshButton').addEventListener('click', refreshEnvironment); $('#exportButton').addEventListener('click', (event) => showExportMenu('overview', event.currentTarget)); $('#exportTimelineButton').addEventListener('click', exportWorkloadTimeline);
    $('#snapshotNowButton').addEventListener('click', takeSnapshotNow);
    $('#wallboardButton').addEventListener('click', () => openWallboard()); $('#wallboardReload').addEventListener('click', loadWallboardData); $('#wallboardExit').addEventListener('click', () => closeWallboard()); $('#wallboardExportButton').addEventListener('click', (event) => showExportMenu('display', event.currentTarget)); $('#wallboardExportForm').addEventListener('submit', exportWallboardView); document.querySelectorAll('[data-wallboard-export-close]').forEach((button) => button.addEventListener('click', () => $('#wallboardExportDialog').close()));
    $('#exportMenu').addEventListener('click', (event) => { const remove = event.target.closest('[data-export-delete]'); if (remove) { const source = $('#exportMenu').dataset.source; const presets = loadExportPresets(); presets.splice(Number(remove.dataset.exportDelete), 1); localStorage.setItem('vt_export_presets', JSON.stringify(presets)); closeExportMenu(); showExportMenu(source, source === 'display' ? $('#wallboardExportButton') : $('#exportButton')); return; } const saved = event.target.closest('[data-export-preset]'); if (saved) { const index = Number(saved.dataset.exportPreset); closeExportMenu(); void runSavedExport(index); return; } const item = event.target.closest('[data-export-action]'); if (item) handleExportMenuAction(item.dataset.exportAction); }); document.addEventListener('click', (event) => { if (!event.target.closest('#exportMenu, #exportButton, #wallboardExportButton')) closeExportMenu(); }); $('#wallboardExportSavePreset').addEventListener('click', saveCurrentExportPreset);
    $('#wallboardExportType').addEventListener('change', updateWallboardExportType); $('#wallboardExportNamespaces').addEventListener('change', () => renderWallboardExportResources(wallboardExportRows)); $('#wallboardExportEnvironmentSearch').addEventListener('input', (event) => filterExportOptions($('#wallboardExportEnvironments'), event.target.value)); $('#wallboardExportNamespaceSearch').addEventListener('input', (event) => filterExportOptions($('#wallboardExportNamespaces'), event.target.value)); $('#wallboardExportResourceSearch').addEventListener('input', (event) => filterExportOptions($('#wallboardExportResources'), event.target.value)); $('#wallboardExportSelectAll').addEventListener('click', () => $('#wallboardExportColumns').querySelectorAll('input').forEach((input) => { input.checked = true; })); $('#wallboardExportSelectNone').addEventListener('click', () => $('#wallboardExportColumns').querySelectorAll('input').forEach((input) => { input.checked = false; })); $('#wallboardGeneralSelectAll').addEventListener('click', () => $('#wallboardGeneralCategories').querySelectorAll('input').forEach((input) => { input.checked = true; })); $('#wallboardGeneralSelectNone').addEventListener('click', () => $('#wallboardGeneralCategories').querySelectorAll('input').forEach((input) => { input.checked = false; }));
    $('#refreshAuditButton').addEventListener('click', loadAccessControl);
    $('#wallboardEnvironment').addEventListener('change', renderWallboard); $('#wallboardNamespace').addEventListener('change', renderWallboard); $('#wallboardSearch').addEventListener('input', renderWallboard);
    $('#wallboardFullscreen').addEventListener('click', async () => {
      try { if (document.fullscreenElement) { await document.exitFullscreen(); $('#wallboardFullscreen').textContent = '⛶ Full screen'; } else { await document.documentElement.requestFullscreen(); $('#wallboardFullscreen').textContent = 'Exit full screen'; } }
      catch { $('#wallboardRefreshState').textContent = 'FULL SCREEN UNAVAILABLE'; }
    });
    $('#snapshotProfileForm').addEventListener('submit', saveSnapshotProfile); $('#cancelSnapshotProfile').addEventListener('click', resetSnapshotProfileForm);
    $('#checkComparisonButton').addEventListener('click', checkComparisonCompatibility); wireProfileChoiceChanges();
    $('#mailSettingsForm').addEventListener('submit', saveMailSettings); $('#testMailButton').addEventListener('click', sendTestMail);
    $('#accessRoleForm').addEventListener('submit', saveAccessRole); $('#cancelAccessRoleEdit').addEventListener('click', resetAccessRoleForm); $('#accessUserForm').addEventListener('submit', createAccessUser);
    $('#addEnvironment').addEventListener('click', () => openEnvironment()); $('#settingsAddEnvironment').addEventListener('click', () => openEnvironment()); $('#editEnvironmentButton').addEventListener('click', () => selected() && openEnvironment(selected())); $('#testConnectionButton').addEventListener('click', testConnection);
    $('#allEnvironments').addEventListener('click', () => selectEnvironment(ALL_ENVIRONMENTS));
    $('#clearEnvironmentSelection').addEventListener('click', () => { state.selectedEnvironmentIds = []; renderEnvironmentList(); });
    $('#exportEnvironmentSelection').addEventListener('click', () => openWallboardExport('overview', 'inventory_selected'));
    $('#clearNamespaceFilter').addEventListener('click', async () => { state.namespaceFilter = null; els.namespaceFilter.value = ''; await loadComponents(); });
    $('#workloadsTab').addEventListener('click', async () => { state.dataView = 'workloads'; $('#workloadsTab').classList.add('active'); $('#namespacesTab').classList.remove('active'); await loadComponents(); });
    $('#namespacesTab').addEventListener('click', async () => { state.dataView = 'namespaces'; state.namespaceFilter = null; els.namespaceFilter.value = ''; $('#namespacesTab').classList.add('active'); $('#workloadsTab').classList.remove('active'); await loadComponents(); });
    els.environmentForm.addEventListener('submit', saveEnvironment); els.rulesForm.addEventListener('submit', addRule);
    els.environmentForm.elements.connectionMode.addEventListener('change', updateConnectionFields);
    document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => button.closest('dialog').close()));
    els.namespaceFilter.addEventListener('change', async () => { state.namespaceFilter = els.namespaceFilter.value || null; await loadComponents(); });
    let searchTimer; els.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadComponents, 260); });
    document.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', async (event) => {
      event.preventDefault(); document.querySelectorAll('.nav-link').forEach((item) => item.classList.remove('active')); link.classList.add('active');
      if (link.hash === '#settings') { setPage('settings'); showSettingsSection(state.settingsSection, true); }
      else if (link.hash === '#namespace-rules') await openRules();
      else if (link.hash === '#overview') { setPage('overview'); history.replaceState(null, '', '#overview'); if (state.selectedId) await loadComponents(); }
    }));
    document.querySelectorAll('[data-settings-section]').forEach((link) => link.addEventListener('click', (event) => { event.preventDefault(); setPage('settings'); showSettingsSection(link.dataset.settingsSection, true); }));
    window.addEventListener('hashchange', () => {
      if (!state.token) return;
      if (location.hash === '#display') openWallboard(false);
      else if (location.hash === '#settings' || location.hash.startsWith('#settings/')) setPage('settings');
      else if (location.hash === '#overview') setPage('overview');
    });
    window.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('#exportMenu').classList.contains('hidden')) { closeExportMenu(); return; } if (event.key === 'Escape' && !$('#wallboardView').classList.contains('hidden')) closeWallboard(); });
    document.querySelectorAll('dialog').forEach((dialog) => dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); }));
  }
  function startClock() { const update = () => { const now = new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }).toUpperCase(); $('#footerClock').textContent = now; $('#wallboardClock').textContent = now; }; update(); setInterval(update, 30000); }
  async function refreshCurrentUser() {
    try { state.user = await json('/auth/me'); localStorage.setItem('vt_user', JSON.stringify(state.user)); setAuthenticated(); if (location.hash.startsWith('#settings')) setPage('settings'); else if (location.hash === '#display') openWallboard(false); }
    catch { signOut(); }
  }
  wireEvents(); startClock();
  if (state.token && state.user) { setAuthenticated(); void refreshCurrentUser(); }
})();
