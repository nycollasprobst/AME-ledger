/* Starting configuration: both trackers, their known columns and a few example tables.
   Only used while no configuration has been saved to Google Sheets yet. */
window.makeDefaultConfig = function () {
  const S = window.DEFAULT_SCHEMA;
  const id = () => Math.random().toString(36).slice(2, 9);
  return {
    schemaVersion: 16,
    settings: { locale: 'en-US' },
    lists: window.makeDefaultLists(),
    trackers: [
      {
        id: 'ar',
        name: 'Weekly AR AME',
        cadence: 'Every Monday',
        blurb: 'Overall accounts receivable balance for the Americas.',
        headerRow: 1,
        defaultSource: 'Sheet1',
        ignoreSheets: ['Fusion'],
        importFilters: [{ col: 'Sales Region', op: 'in', v: ['AME'] }],
        schema: S.ar,
        typeOverrides: {},
        calcColumns: [
          { id: 'cust', label: 'Customer #', source: 'Sheet1', type: 'formula', resultType: 'text',
            expr: "String([Customer Number] == null ? '' : [Customer Number]).replace(/^0+(?=\\d)/, '')" },
          window.AR_OWNER_CALC
        ],
        suppFiles: [],
        manualColumns: [],
        views: window.makeArViews()
      },
      {
        id: 'ebs',
        name: 'EBs on HOLD',
        cadence: 'Every Friday',
        blurb: 'Tickets on hold, with owners and notes.',
        headerRow: 3,
        defaultSource: 'Sheet1',
        ignoreSheets: [],
        importFilters: [{ col: 'Sales Region', op: 'in', v: ['Americas'] }],
        schema: S.ebs,
        typeOverrides: {},
        calcColumns: [window.EBS_OWNER_CALC],
        manualColumns: [{ id: 'obs', label: 'Comments', source: 'Sheet1', keyColumn: 'Reference', type: 'text', options: '' }],
        suppFiles: [window.makeCaraDef()],
        views: [window.makeEbsView()]
      }
    ]
  };
};

/* Lista de apoio "Account owner": quem cuida de cada conta, cruzada pelo IC01.
   Começa vazia; importe o arquivo em Developer → Lookup lists → Account owner. */
window.makeDefaultLists = function () {
  return { owners: { name: 'Account owner', key: 'IC01', columns: ['IC01', 'Customer', 'Account owner'], rows: [] } };
};
window.AR_OWNER_CALC = { id: 'owner', label: 'Account owner', source: 'Sheet1', type: 'lookup', col: 'Customer Number', list: 'owners', listKey: 'IC01', ret: 'Account owner', fallbackText: '' };
/* Arquivo de apoio semanal do EBs on HOLD: só traz o criador de cada ticket, nada é guardado do arquivo. */
window.CARA_COLUMNS = ["Reference", "COREID", "ICO1", "Customer Name", "Sales Channel", "Channel Customer", "Biling Enquiry Raised By Customer", "Status", "Status Date", "Reject Reason", "Root Cause", "Product line", "Billing Enquiry Type", "Billing Enquiry Sub-Type", "Root Cause (2)", "Carrier Name", "SMIS Code", "Invoice Number", "Related Credit Request Ref. No.", "Credit Amount [USD]", "Credit Amount [EUR]", "Requestor Group", "Enquiry Source", "Creator", "Created Date", "Submitter", "Submitted Date", "Sent back to Creator for Clarification", "Send back to Creator for Clarification By", "Send back to Creator for Clarification Date", "Last Submitter", "Last Submitted Date", "Accepted By", "Accepted Date", "Closed By", "Closed Date", "Rejected By", "Rejected Date", "Sales Region", "Sales Country", "RSC", "RSC Description", "Entity", "Entity Description", "Billing Team", "Billing Analyst", "BAN", "Additional BANs", "Order Number", "Installed Offer ID", "Order Type", "Question", "Customer Managerment Code", "Aging", "Last Comment", "Last Comment By", "Last Comment Date", "Rebill Payment Terms", "Reset Payment Terms"];
window.makeCaraDef = function () {
  return { id: 'cara', name: 'CARA report', source: 'Sheet1', matchCol: 'Reference', fileKey: 'Reference', bring: ['Creator'], columns: window.CARA_COLUMNS.slice() };
};

/* EBs on HOLD: dono da conta pelo IC01 do ticket, e a tabela no formato do report semanal. */
window.EBS_OWNER_CALC = { id: 'owner', label: 'Account owner', source: 'Sheet1', type: 'lookup', col: 'IC01', list: 'owners', listKey: 'IC01', ret: 'Account owner', fallbackText: '' };
window.makeEbsView = function () {
  return {
    id: Math.random().toString(36).slice(2, 9), name: 'Open tickets', type: 'pivot', source: 'Sheet1', published: true, countLabel: 'Open tickets', changes: { key: 'Reference' },
    description: 'Every ticket on hold, with who opened it, the account owner and comments.',
    filters: [], filterMode: 'all',
    pivot: {
      layout: 'flat', rows: ['Reference'], labels: {},
      attrs: [
        { col: 'IC01', label: 'IC01', pos: 'middle' }, { col: 'IC01 Name', label: 'IC01 Name', pos: 'middle' },
        { col: 'Aging', label: 'Aging', pos: 'middle', fmt: 'int' },
        { col: 'x:cara:Creator', label: 'EB creator', pos: 'after' }, { col: 'c:owner', label: 'Account owner', pos: 'after' },
        { col: 'm:obs', label: 'Comments', pos: 'after' }
      ],
      colDim: '', colOrder: '',
      measures: [{ agg: 'sum', col: 'On Hold Amount (EUR)', label: 'Total', fmt: 'eur' }],
      totalLabel: '', totalRow: 'all', sortBy: 'label', sortDir: 'asc', topN: 0, topOther: false, heat: false, cond: [],
      detail: ['Reference', 'Charge Type', 'On Hold Amount (EUR)', 'Invoicing Currency', 'Invoicing Amount', 'On Hold Reason', 'Status', 'Billing Analyst', 'Last Comment']
    },
    kpis: [],
    viewerFilters: ['c:owner', 'x:cara:Creator']
  };
};

/* As duas tabelas do Weekly AR AME, no formato dos relatórios em Excel. */
window.AR_AGING_ORDER = 'Not Yet Due, 1-30 days, 31-60 days, 61-90 days, 91-180 days, 181-360 days, 360+ days';
window.AR_OVERDUE = ['91-180 days', '181-360 days', '360+ days'];
/** Indicadores do TOP 20: total das contas mostradas e uma linha por período acima de 90 dias (só dessas contas). */
window.makeTopKpis = () => [{ label: 'Top 20 total balance', agg: 'sum', col: 'Dollar Value', fmt: 'usda', scope: 'shown' }]
  .concat(window.AR_OVERDUE.map(a => ({ label: a, agg: 'sum', col: 'Dollar Value', fmt: 'usda', scope: 'shown', filter: { col: 'Aging', op: 'in', v: [a] } })));
/* Aba de gráficos do Weekly AR AME. */
window.makeArCharts = function () {
  return {
    id: Math.random().toString(36).slice(2, 9), name: 'Charts', type: 'charts', source: 'Sheet1', published: true,
    description: 'Where the open balance sits: by aging and by customer, and how it has moved.',
    filters: [], filterMode: 'all', kpis: [], viewerFilters: ['c:owner', 'Region'],
    charts: { amount: 'Dollar Value', aging: 'Aging', agingOrder: window.AR_AGING_ORDER, customer: 'c:cust', customerName: 'Customer Name', owner: 'c:owner', fmt: 'usda', overdue: window.AR_OVERDUE.join(', ') }
  };
};
/* Aba de comparação do Weekly AR AME (report atual contra outro mês). */
window.makeArCompare = function () {
  return {
    id: Math.random().toString(36).slice(2, 9), name: 'Compare', type: 'compare', source: 'Sheet1', published: true,
    description: 'This report against an earlier one: what went up, what went down and by how much.',
    filters: [], filterMode: 'all', kpis: [], viewerFilters: ['c:owner', 'Region'],
    charts: { amount: 'Dollar Value', aging: 'Aging', agingOrder: window.AR_AGING_ORDER, customer: 'c:cust', customerName: 'Customer Name', owner: 'c:owner', fmt: 'usda', overdue: window.AR_OVERDUE.join(', ') }
  };
};
/* Aba por account owner: um cartão por pessoa; ao clicar, a tabela base filtrada por ela. */
window.makeArOwners = function (baseId) {
  return {
    id: Math.random().toString(36).slice(2, 9), name: 'By account owner', type: 'owners', source: 'Sheet1', published: true,
    description: 'Pick an account owner to see their accounts.',
    filters: [], filterMode: 'all', kpis: [], viewerFilters: [],
    owners: { base: baseId || '', col: 'c:owner' }
  };
};
window.makeArViews = function () {
  const id = () => Math.random().toString(36).slice(2, 9);
  return [
    {
      id: id(), name: 'All AME accounts', type: 'pivot', source: 'Sheet1', published: true,
      description: 'Every Americas account, with the open balance split by aging.',
      filters: [], filterMode: 'all',
      pivot: {
        layout: 'flat', rows: ['c:cust', 'Customer Name'], labels: { 'c:cust': 'Customer', 'Customer Name': 'Customer name' },
        attrs: [{ col: 'c:owner', label: 'OTC Owner', pos: 'before' }],
        colDim: 'Aging', colOrder: window.AR_AGING_ORDER,
        measures: [{ agg: 'sum', col: 'Dollar Value', label: 'Open balance', fmt: 'usda' }],
        totalLabel: 'Grand Total', totalRow: 'all', sortBy: 'label', sortDir: 'asc', topN: 0, topOther: false, heat: false,
        cond: window.AR_OVERDUE.map(cv => ({ cv, op: 'gt', v: '0', tone: 'yellow' })),
        detail: ['Customer Name', 'Transaction Number', 'Transaction Type', 'Transaction Date', 'Due Date', 'Days Late', 'Aging', 'Dollar Value']
      },
      kpis: [
        { label: 'Total open balance', agg: 'sum', col: 'Dollar Value', fmt: 'usda', pick: 'Aging' },
        { label: 'Over 90 days', agg: 'sum', col: 'Dollar Value', fmt: 'usda', filter: { col: 'Aging', op: 'in', v: window.AR_OVERDUE.slice() } },
        { label: 'Accounts', agg: 'distinct', col: 'Customer Number', fmt: 'int' }
      ],
      viewerFilters: ['c:owner', 'Region']
    },
    {
      id: id(), name: 'TOP 20 AME', type: 'pivot', source: 'Sheet1', published: true,
      description: 'The 20 accounts with the largest balance more than 90 days past due.',
      filters: [{ col: 'Aging', op: 'in', v: window.AR_OVERDUE.slice() }], filterMode: 'all',
      pivot: {
        layout: 'flat', rows: ['c:cust', 'Customer Name'], labels: { 'c:cust': 'IC01', 'Customer Name': 'Customer Name' },
        attrs: [{ col: 'c:owner', label: 'OTC name', pos: 'after' }],
        colDim: 'Aging', colOrder: window.AR_AGING_ORDER,
        measures: [{ agg: 'sum', col: 'Dollar Value', label: 'Open balance', fmt: 'usda' }],
        totalLabel: 'Grand Total', totalRow: 'grand', sortBy: 'm0', sortDir: 'desc', topN: 20, topOther: false, heat: false, delta: true,
        cond: [],
        detail: ['Customer Name', 'Transaction Number', 'Transaction Type', 'Transaction Date', 'Due Date', 'Days Late', 'Aging', 'Dollar Value']
      },
      kpis: window.makeTopKpis(),
      viewerFilters: []
    },
    window.makeArCharts(),
    window.makeArCompare()
  ].reduce((all, v, i, arr) => { all.push(v); if (i === 1) all.push(window.makeArOwners(arr[0].id)); return all; }, []);
};
