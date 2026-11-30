const sdk = "https://www.gstatic.com/firebasejs/13.4.0/";
const [appApi, authApi, dbApi] = await Promise.all([
  import(sdk + "firebase-app.js"),
  import(sdk + "firebase-auth.js"),
  import(sdk + "firebase-firestore.js"),
]);

export function connect(config, onSession) {
  const app = appApi.initializeApp(config);
  const auth = authApi.getAuth(app);
  const db = dbApi.getFirestore(app);
  const provider = new authApi.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  authApi.onAuthStateChanged(auth, user => onSession(user ? session(user) : null));

  function session(user) {
    const decks = dbApi.collection(db, "flashcardUsers", user.uid, "decks");
    const ref = id => dbApi.doc(decks, id);
    const changed = () => new Error("別の端末で教材が変更されました。最新版を開き直すか、別の名前で保存してください。");
    function payload(record) {
      const { name, text, settings, count } = record;
      if (new TextEncoder().encode(text).length > 800000) {
        throw new Error("教材が大きすぎます。同期する教材を分けてください。");
      }
      return { name, text, settings, count, updated: dbApi.serverTimestamp(), revision: crypto.randomUUID() };
    }

    return {
      email: user.email || "",
      watch(onData, onError) {
        return dbApi.onSnapshot(decks, { includeMetadataChanges: true }, snapshot => {
          const records = [];
          const migrated = new Set();
          for (const entry of snapshot.docs) {
            const data = entry.data();
            if (entry.id.startsWith("local-")) migrated.add(entry.id);
            if (!data.deleted) {
              records.push({ ...data, key: entry.id, updated: data.updated?.toMillis() ?? Date.now() });
            }
          }
          onData(records.sort((a, b) => b.updated - a.updated), migrated,
            !snapshot.metadata.fromCache);
        }, onError);
      },
      async save(record, previous) {
        const id = previous?.key || crypto.randomUUID();
        const document = ref(id);
        const data = payload(record);
        if (previous) {
          await dbApi.runTransaction(db, async transaction => {
            const current = await transaction.get(document);
            if (current.data()?.revision !== previous.revision) throw changed();
            transaction.set(document, data);
          });
        } else {
          await dbApi.setDoc(document, data);
        }
        return { ...record, key: id, revision: data.revision };
      },
      async remove(record) {
        const document = ref(record.key);
        await dbApi.runTransaction(db, async transaction => {
          const current = await transaction.get(document);
          if (current.data()?.revision !== record.revision) throw changed();
          if (record.key.startsWith("local-")) transaction.set(document, { deleted: true });
          else transaction.delete(document);
        });
      },
      async addFiles(records) {
        const size = new TextEncoder().encode(JSON.stringify(records)).length;
        if (records.length > 500 || size > 8000000) {
          throw new Error("一度に同期できる量を超えています。教材を複数のファイルに分けてください。");
        }
        const batch = dbApi.writeBatch(db);
        for (const record of records) batch.set(dbApi.doc(decks), payload(record));
        await batch.commit();
      },
      async migrate(entries) {
        const prepared = entries.map(({ id, record }) => ({ document: ref(id), data: payload(record) }));
        for (const { document, data } of prepared) {
          await dbApi.runTransaction(db, async transaction => {
            const current = await transaction.get(document);
            if (!current.exists()) transaction.set(document, data);
          });
        }
      },
    };
  }

  return {
    signIn: () => authApi.signInWithPopup(auth, provider),
    signOut: () => authApi.signOut(auth),
  };
}
