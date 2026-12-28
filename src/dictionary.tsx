import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  SectionList,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Sign } from "./core/types";
import { translator } from "./i18n";
import { Icon } from "./icon";
import { languages, type LanguageId } from "./languages";
import { PHRASES } from "./phrases";
import { Pictogram } from "./pictograms";
import { searchKey } from "./settle";
import {
  buildLexicalTree,
  resolvePath,
  searchLexicalTree,
  type DictionaryItem,
  type GroupMatch,
  type LexicalNode,
} from "./taxonomy";

const SITE = "https://ensenas.cesargdm.com";

export type Palette = {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  onAccent: string;
  mic: string;
};

type GridEntry =
  | { kind: "group"; node: LexicalNode; path: string[]; subtitle?: string }
  | { kind: "item"; item: DictionaryItem }
  | { kind: "spacer"; id: string };

export function DictionaryModal({
  visible,
  lang,
  dark,
  palette: c,
  onClose,
  onPick,
}: {
  visible: boolean;
  lang: LanguageId;
  dark: boolean;
  palette: Palette;
  onClose: () => void;
  onPick: (say: string | Sign) => void;
}) {
  const t = translator(lang);
  const { width } = useWindowDimensions();
  const [mode, setMode] = useState<"pictograms" | "list">("pictograms");
  const [query, setQuery] = useState("");
  const [path, setPath] = useState<string[]>([]);
  const listRef = useRef<FlatList<GridEntry>>(null);
  const crumbsRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (visible) {
      setQuery("");
      setPath([]);
    }
  }, [visible, lang]);

  const tree = useMemo(() => (visible ? buildLexicalTree(lang) : undefined), [lang, visible]);
  const trail = useMemo(() => (tree ? resolvePath(tree, path) : []), [tree, path]);
  const current = trail[trail.length - 1];

  const searched = useMemo(() => {
    if (!tree || !query.trim()) return undefined;
    return searchLexicalTree(tree, query, t);
  }, [tree, query, lang]);

  const sections = useMemo(() => {
    if (!visible || mode !== "list") return [];
    const { letters, words } = languages[lang];
    const names = new Map<Sign, string[]>();
    for (const [name, sign] of Object.entries(words)) names.set(sign, [...(names.get(sign) ?? [sign.gloss]), name]);
    const numbers = Object.keys(words)
      .filter((name) => /^\d+$/.test(name))
      .map((name) => ({
        title: name,
        say: { ...words[name]!, gloss: name } as Sign,
        names: [name, ...names.get(words[name]!)!],
      }));
    const signs = (list: [Sign, string[]][]) =>
      list
        .map(([sign, all]) => ({ title: sign.gloss, say: sign, names: all }))
        .sort((x, y) => x.title.localeCompare(y.title, lang === "asl" ? "en" : "es"));
    const all = [
      {
        title: "Frases comunes",
        data: PHRASES[lang].map((phrase) => ({ title: phrase, say: phrase as string | Sign, names: [phrase] })),
      },
      { title: "Palabras", data: signs([...names].filter(([sign]) => !/^\d+$/.test(sign.gloss))) },
      { title: "Números", data: numbers },
      { title: "Letras", data: signs(Object.values(letters).map((sign) => [sign, [sign.gloss]])) },
    ].map((section) => ({
      ...section,
      data: section.data.map((item) => ({ ...item, names: item.names.map(searchKey) })),
    }));
    const wanted = searchKey(query);
    if (!wanted) return all;
    return all
      .map((section) => ({
        ...section,
        data: section.data.filter((item) => item.names.some((name) => name.includes(wanted))),
      }))
      .filter((section) => section.data.length);
  }, [visible, mode, lang, query]);

  const cols = width >= 620 ? 4 : width >= 400 ? 3 : 2;

  const gridEntries = useMemo<GridEntry[]>(() => {
    if (!current) return [];
    const base: GridEntry[] = searched
      ? searched.items.map((item) => ({ kind: "item", item }))
      : [
          ...current.children.map((node): GridEntry => ({ kind: "group", node, path: [...path, node.id] })),
          ...current.items.map((item): GridEntry => ({ kind: "item", item })),
        ];
    const rem = base.length % cols;
    if (!base.length || rem === 0) return base;
    return [...base, ...Array.from({ length: cols - rem }, (_, i): GridEntry => ({ kind: "spacer", id: `sp-${i}` }))];
  }, [current, searched, path, cols]);

  const navigateTo = (nextPath: string[]) => {
    setQuery("");
    setPath(nextPath);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  };

  const pick = (say: string | Sign) => {
    onClose();
    onPick(say);
  };
  const label: TextStyle = { color: c.ink, fontSize: 13, fontWeight: "700" };
  const small: TextStyle = { color: c.muted, fontSize: 12 };
  const column = { width: "100%", maxWidth: 720, alignSelf: "center", paddingHorizontal: 12 } as const;

  const link = (title: string, url: string) => (
    <Text accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={small}>
      {title}
    </Text>
  );

  const footer = (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 16, paddingVertical: 18 }}>
      {link(t("Código en GitHub"), "https://github.com/cesargdm/text-to-sign")}
      {link(t("Solo uso no comercial"), "https://polyformproject.org/licenses/noncommercial/1.0.0")}
      {link(t("Licencias de terceros"), `${SITE}/third-party-licenses.txt`)}
    </View>
  );

  const renderGroupChip = (match: GroupMatch) => {
    const tint = dark ? match.node.tint[1] : match.node.tint[0];
    return (
      <Pressable
        key={match.path.join("/")}
        accessibilityRole="button"
        accessibilityLabel={`${t(match.node.title)} (${match.node.count})`}
        onPress={() => navigateTo(match.path)}
        style={({ pressed }) => [
          {
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 14,
            backgroundColor: c.surface,
          },
          pressed && { opacity: 0.65 },
        ]}
      >
        <Pictogram
          spec={match.node.pictogram}
          size={30}
          ink={c.ink}
          accent={tint}
          muted={c.muted}
          bg={c.bg}
          dark={dark}
        />
        <View style={{ gap: 1 }}>
          <Text style={[label, { fontSize: 13 }]}>{t(match.node.title)}</Text>
          <Text style={[small, { fontSize: 11 }]}>
            {match.parentTitle ? `${match.parentTitle} · ` : ""}
            {match.node.count}
          </Text>
        </View>
        <Icon name="chevron" color={c.muted} size={15} />
      </Pressable>
    );
  };

  const renderGridTile = ({ item: entry }: { item: GridEntry }) => {
    if (entry.kind === "spacer") return <View style={{ flex: 1 }} pointerEvents="none" />;
    if (entry.kind === "group") {
      const tint = dark ? entry.node.tint[1] : entry.node.tint[0];
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t(entry.node.title)}, ${entry.node.count}`}
          onPress={() => navigateTo(entry.path)}
          style={({ pressed }) => [
            {
              flex: 1,
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              paddingVertical: 14,
              paddingHorizontal: 10,
              borderRadius: 16,
              backgroundColor: c.surface,
              minHeight: 132,
            },
            pressed && { opacity: 0.7 },
          ]}
        >
          <View
            style={{
              width: 60,
              height: 60,
              borderRadius: 16,
              backgroundColor: `${tint}${dark ? "24" : "18"}`,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Pictogram
              spec={entry.node.pictogram}
              size={50}
              ink={c.ink}
              accent={tint}
              muted={c.muted}
              bg={c.bg}
              dark={dark}
            />
          </View>
          <Text
            numberOfLines={2}
            style={{ color: c.ink, fontSize: 13, fontWeight: "700", textAlign: "center", lineHeight: 17 }}
          >
            {t(entry.node.title)}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            <Text style={[small, { fontSize: 11, fontWeight: "600" }]}>{entry.node.count}</Text>
            <Icon name="chevron" color={c.muted} size={13} />
          </View>
        </Pressable>
      );
    }

    const { item } = entry;
    const tint = dark ? item.tint[1] : item.tint[0];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={item.title}
        onPress={() => pick(item.say)}
        style={({ pressed }) => [
          {
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            paddingVertical: 12,
            paddingHorizontal: 8,
            borderRadius: 16,
            backgroundColor: c.surface,
            minHeight: 112,
          },
          pressed && { opacity: 0.65 },
        ]}
      >
        <Pictogram spec={item.pictogram} size={48} ink={c.ink} accent={tint} muted={c.muted} bg={c.bg} dark={dark} />
        <Text
          numberOfLines={2}
          style={{ color: c.ink, fontSize: 13, fontWeight: "600", textAlign: "center", lineHeight: 16 }}
        >
          {item.title}
        </Text>
      </Pressable>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <View style={[column, { gap: 10, paddingTop: 12, paddingBottom: 8 }]}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <Text accessibilityRole="header" style={[label, { fontSize: 17 }]}>
              {t("Señas disponibles")}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flexDirection: "row", padding: 3, borderRadius: 20, backgroundColor: c.surface, gap: 2 }}>
                {(
                  [
                    ["pictograms", "Pictogramas", "grid"],
                    ["list", "Lista", "list"],
                  ] as const
                ).map(([id, title, iconName]) => {
                  const active = mode === id;
                  return (
                    <Pressable
                      key={id}
                      accessibilityRole="button"
                      accessibilityLabel={t(title)}
                      accessibilityState={{ selected: active }}
                      onPress={() => setMode(id)}
                      style={{
                        minHeight: 34,
                        minWidth: 38,
                        paddingHorizontal: 10,
                        borderRadius: 17,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 5,
                        backgroundColor: active ? c.ink : "transparent",
                      }}
                    >
                      <Icon name={iconName} color={active ? c.bg : c.ink} size={17} />
                      {width >= 440 && (
                        <Text style={{ color: active ? c.bg : c.ink, fontSize: 12, fontWeight: "700" }}>
                          {t(title)}
                        </Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Cerrar")}
                onPress={onClose}
                style={{
                  minHeight: 40,
                  minWidth: 40,
                  justifyContent: "center",
                  alignItems: "center",
                  borderRadius: 20,
                  backgroundColor: c.surface,
                }}
              >
                <Icon name="close" color={c.ink} />
              </Pressable>
            </View>
          </View>

          <TextInput
            accessibilityLabel={t("Buscar")}
            placeholder={t("Buscar")}
            placeholderTextColor={c.muted}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
            inputMode="search"
            style={{
              minHeight: 44,
              borderRadius: 12,
              paddingHorizontal: 14,
              fontSize: 16,
              color: c.ink,
              backgroundColor: c.surface,
            }}
          />

          {mode === "pictograms" && !query.trim() && path.length > 0 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Atrás")}
                onPress={() => navigateTo(path.slice(0, -1))}
                style={({ pressed }) => [
                  {
                    minHeight: 36,
                    minWidth: 36,
                    paddingHorizontal: 10,
                    borderRadius: 18,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    backgroundColor: c.surface,
                  },
                  pressed && { opacity: 0.65 },
                ]}
              >
                <Icon name="back" color={c.ink} size={18} />
                <Text style={[label, { fontSize: 12 }]}>{t("Atrás")}</Text>
              </Pressable>
              <ScrollView
                ref={crumbsRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                onContentSizeChange={() => crumbsRef.current?.scrollToEnd({ animated: false })}
                contentContainerStyle={{ alignItems: "center", gap: 4, paddingRight: 8 }}
              >
                {trail.map((node, index) => {
                  const last = index === trail.length - 1;
                  return (
                    <View key={node.id} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      {index > 0 && <Icon name="chevron" color={c.muted} size={14} />}
                      <Pressable
                        disabled={last}
                        accessibilityRole="button"
                        onPress={() => navigateTo(path.slice(0, index))}
                        style={{ paddingVertical: 6, paddingHorizontal: 4 }}
                      >
                        <Text style={{ color: last ? c.ink : c.muted, fontSize: 13, fontWeight: last ? "800" : "600" }}>
                          {t(index === 0 ? "Inicio" : node.title)}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          )}
        </View>

        {mode === "pictograms" ? (
          <FlatList
            ref={listRef}
            key={`grid-${cols}-${path.join("/")}`}
            data={gridEntries}
            numColumns={cols}
            keyExtractor={(entry) =>
              entry.kind === "group" ? `g:${entry.node.id}` : entry.kind === "item" ? `i:${entry.item.id}` : entry.id
            }
            keyboardShouldPersistTaps="handled"
            initialNumToRender={24}
            maxToRenderPerBatch={24}
            windowSize={5}
            contentContainerStyle={[column, { gap: 10, paddingTop: 4, paddingBottom: 16 }]}
            columnWrapperStyle={{ gap: 10 }}
            renderItem={renderGridTile}
            ListHeaderComponent={
              searched?.groups.length ? (
                <View style={{ gap: 8, marginBottom: 6 }}>
                  <Text style={[small, { fontWeight: "700" }]}>{t("Grupos")}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {searched.groups.map(renderGroupChip)}
                  </ScrollView>
                </View>
              ) : undefined
            }
            ListEmptyComponent={
              searched?.groups.length ? undefined : (
                <Text style={[small, { paddingVertical: 16 }]}>{t("Sin resultados")}</Text>
              )
            }
            ListFooterComponent={footer}
          />
        ) : (
          <SectionList
            sections={sections}
            keyExtractor={(item) => item.title}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={column}
            renderSectionHeader={({ section }) => (
              <Text
                accessibilityRole="header"
                style={[small, { fontWeight: "700", paddingVertical: 8, backgroundColor: c.bg }]}
              >
                {t(section.title)}
              </Text>
            )}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => pick(item.say)}
                style={({ pressed }) => [{ minHeight: 44, justifyContent: "center" }, pressed && { opacity: 0.5 }]}
              >
                <Text style={{ color: c.ink, fontSize: 16 }}>{item.title}</Text>
              </Pressable>
            )}
            ListEmptyComponent={<Text style={small}>{t("Sin resultados")}</Text>}
            ListFooterComponent={footer}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}
