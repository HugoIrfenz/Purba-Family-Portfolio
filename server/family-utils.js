// Server-only family graph/statistics helpers. No browser globals are used.
function computeStats(members) {
  const st = { total: members.length, byGeneration: [], branchCount: 0, cityCount: 0 };
  const gens = new Map(), branches = new Set(), cities = new Set();
  for (const m of members) {
    gens.set(m.generation, (gens.get(m.generation) || 0) + 1);
    if (m.branch) branches.add(m.branch);
    if (m.city) cities.add(m.city);
  }
  st.byGeneration = Array.from(gens.entries()).map(([gen, count]) => ({ gen, count })).sort((a, b) => a.gen - b.gen);
  st.branchCount = branches.size;
  st.cityCount = cities.size;
  return st;
}

function relationIds(member, key) {
  return Array.isArray(member && member[key]) ? member[key] : [];
}

function sameIds(a, b) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

// Add reciprocal links, and when a previous snapshot is supplied also remove
// reverse links for relations explicitly removed by the edited card.
function syncRelations(members, previousMembers) {
  const byId = new Map(members.map((m) => [m.id, m]));
  for (const m of members) {
    m.parents = relationIds(m, 'parents').slice();
    m.spouses = relationIds(m, 'spouses').slice();
    m.children = relationIds(m, 'children').slice();
  }

  if (Array.isArray(previousMembers)) {
    const previous = new Map(previousMembers.map((m) => [m.id, m]));
    const pairs = [
      ['parents', 'children'],
      ['children', 'parents'],
      ['spouses', 'spouses'],
    ];
    for (const m of members) {
      const old = previous.get(m.id);
      if (!old) continue;
      for (const [key, reverseKey] of pairs) {
        const before = relationIds(old, key);
        const after = relationIds(m, key);
        if (sameIds(before, after)) continue;
        for (const id of before) {
          if (after.includes(id)) continue;
          const other = byId.get(id);
          if (other) other[reverseKey] = relationIds(other, reverseKey).filter((reverseId) => reverseId !== m.id);
        }
      }
    }
  }

  for (const m of members) {
    for (const id of m.parents) {
      const parent = byId.get(id);
      if (parent && !parent.children.includes(m.id)) parent.children.push(m.id);
    }
    for (const id of m.children) {
      const child = byId.get(id);
      if (child && !child.parents.includes(m.id)) child.parents.push(m.id);
    }
    for (const id of m.spouses) {
      const spouse = byId.get(id);
      if (spouse && !spouse.spouses.includes(m.id)) spouse.spouses.push(m.id);
    }
  }
  return members;
}

function applyChangeRequest(members, req) {
  const before = members.map((m) => JSON.parse(JSON.stringify(m)));
  if (req.type === 'edit') {
    const member = members.find((m) => m.id === req.memberId);
    if (member) Object.assign(member, req.payload || {});
  } else if (req.type === 'add') {
    if (!members.some((m) => m.id === req.memberId)) {
      members.push(Object.assign({
        id: req.memberId, source: 'html', provisional: false, reviewNotes: '',
        parents: [], spouses: [], children: [],
      }, req.payload || {}, { id: req.memberId }));
    }
  } else if (req.type === 'delete') {
    for (let i = members.length - 1; i >= 0; i--) {
      if (members[i].id === req.memberId) members.splice(i, 1);
    }
    for (const m of members) {
      m.parents = relationIds(m, 'parents').filter((id) => id !== req.memberId);
      m.spouses = relationIds(m, 'spouses').filter((id) => id !== req.memberId);
      m.children = relationIds(m, 'children').filter((id) => id !== req.memberId);
    }
  }
  return syncRelations(members, before);
}

module.exports = { computeStats, syncRelations, applyChangeRequest };
