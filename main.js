const { Plugin, ItemView, Modal, Notice, Setting, PluginSettingTab, TFile } = require("obsidian");

const VIEW_TYPE_GACHA = "gacha-tracker-view";
const DEFAULT_DATA = { version: 6, characters: [], pools: [] };

function uid(prefix = "id") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
function imagePath(name) {
  return `Gacha Tracker/images/${name}`;
}
async function ensureFolder(app, path) {
  const parts = path.split("/");
  let cur = "";
  for (const part of parts) {
    cur = cur ? `${cur}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(cur)) {
      try { await app.vault.createFolder(cur); } catch (_) {}
    }
  }
}
async function importImage(app, file) {
  if (!file) return null;
  await ensureFolder(app, "Gacha Tracker/images");
  const ext = (file.name.split(".").pop() || "png").toLowerCase();
  const path = imagePath(`${uid("img")}.${ext}`);
  const data = await file.arrayBuffer();
  await app.vault.createBinary(path, data);
  return path;
}
function imageSrc(app, path) {
  if (!path) return "";
  const f = app.vault.getAbstractFileByPath(path);
  return f instanceof TFile ? app.vault.getResourcePath(f) : "";
}

function applyCharacterImageFocus(img, character) {
  const x = Number.isFinite(Number(character?.imagePosX)) ? Number(character.imagePosX) : 50;
  const y = Number.isFinite(Number(character?.imagePosY)) ? Number(character.imagePosY) : 18;
  const zoom = Number.isFinite(Number(character?.imageZoom)) ? Number(character.imageZoom) : 1.4;
  img.style.objectPosition = `${x}% ${y}%`;
  img.style.transformOrigin = `${x}% ${y}%`;
  img.style.transform = `scale(${zoom})`;
}


function pinyinInitials(text) {
  const collator = new Intl.Collator("zh-CN-u-co-pinyin");
  const initials = "ABCDEFGHJKLMNOPQRSTWXYZ";
  const boundaries = "阿八嚓哒妸发旮哈讥咔垃妈拏噢妑七呥仨他屲夕丫帀";
  return [...String(text || "")].map(ch => {
    if (/[A-Za-z]/.test(ch)) return ch.toUpperCase();
    for (let i = boundaries.length - 1; i >= 0; i--) {
      if (collator.compare(ch, boundaries[i]) >= 0) return initials[i] || "";
    }
    return "";
  }).join("");
}

class ConfirmModal extends Modal {
  constructor(app, message, onConfirm) {
    super(app);
    this.message = message;
    this.onConfirm = onConfirm;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.createEl("h3", { text: "确认操作" });
    this.contentEl.createEl("p", { text: this.message });
    const row = this.contentEl.createDiv({ cls: "modal-button-container" });
    new Setting(row)
      .addButton(b => b.setButtonText("取消").onClick(() => this.close()))
      .addButton(b => b.setButtonText("确认").setCta().onClick(async () => {
        await this.onConfirm();
        this.close();
      }));
  }
}



class CharacterModal extends Modal {
  constructor(app, character, onSave) {
    super(app);
    this.character = character;
    this.onSave = onSave;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: this.character ? "编辑密探" : "新增密探" });

    let name = this.character?.name || "";
    let image = this.character?.image || "";
    let element = this.character?.element || "混沌";
    let profession = this.character?.profession || "破军";
    let keywordLeft = this.character?.keywordLeft || "";
    let keywordRight = this.character?.keywordRight || "";
    let imagePosX = Number.isFinite(Number(this.character?.imagePosX)) ? Number(this.character.imagePosX) : 50;
    let imagePosY = Number.isFinite(Number(this.character?.imagePosY)) ? Number(this.character.imagePosY) : 18;
    let imageZoom = Number.isFinite(Number(this.character?.imageZoom)) ? Number(this.character.imageZoom) : 1.4;

    new Setting(this.contentEl)
      .setName("密探名称")
      .addText(t => t.setValue(name).onChange(v => name = v));

    const imageSetting = new Setting(this.contentEl)
      .setName("密探图片")
      .setDesc("缩略图固定 3:4，并放大 1.4 倍；下方可手动移动取景位置。");

    const previewWrap = this.contentEl.createDiv({ cls: "character-image-editor" });
    const previewFrame = previewWrap.createDiv({ cls: "character-image-preview-frame" });
    const previewImg = previewFrame.createEl("img", { cls: "character-image-preview" });
    const previewEmpty = previewFrame.createDiv({ cls: "character-image-preview-empty", text: "暂无图片" });

    const refreshPreview = () => {
      const src = imageSrc(this.app, image);
      if (!src) {
        previewImg.style.display = "none";
        previewEmpty.style.display = "";
        return;
      }
      previewImg.src = src;
      previewImg.style.display = "";
      previewEmpty.style.display = "none";
      previewImg.style.objectPosition = `${imagePosX}% ${imagePosY}%`;
      previewImg.style.transformOrigin = `${imagePosX}% ${imagePosY}%`;
      previewImg.style.transform = `scale(${imageZoom})`;
    };

    imageSetting.addButton(b => b.setButtonText(image ? "更换图片" : "导入图片").onClick(async () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = async () => {
        const path = await importImage(this.app, input.files?.[0]);
        if (path) {
          image = path;
          refreshPreview();
          new Notice("密探图片已保存");
        }
      };
      input.click();
    }));

    if (image) {
      imageSetting.addButton(b => b.setButtonText("移除图片").onClick(() => {
        image = "";
        refreshPreview();
        new Notice("已移除密探图片引用");
      }));
    }

    const makeSlider = (label, desc, initial, onChange) => {
      const setting = new Setting(this.contentEl).setName(label).setDesc(desc);
      const wrap = setting.controlEl.createDiv({ cls: "image-position-control" });
      const range = wrap.createEl("input");
      range.type = "range";
      range.min = "0";
      range.max = "100";
      range.step = "1";
      range.value = String(initial);
      const valueEl = wrap.createSpan({ cls: "image-position-value", text: String(initial) });
      range.oninput = () => {
        const value = Number(range.value);
        onChange(value);
        valueEl.setText(String(value));
        refreshPreview();
      };
    };

    makeSlider("左右移动", "0 最靠左，100 最靠右。", imagePosX, v => imagePosX = v);
    makeSlider("上下移动", "0 最靠上，100 最靠下。人物脸部偏低时把数值调小。", imagePosY, v => imagePosY = v);

    const zoomSetting = new Setting(this.contentEl)
      .setName("图片缩放")
      .setDesc("默认 1.4 倍，可在 1.0–2.2 倍之间调整。");
    const zoomWrap = zoomSetting.controlEl.createDiv({ cls: "image-position-control" });
    const zoomRange = zoomWrap.createEl("input");
    zoomRange.type = "range";
    zoomRange.min = "1";
    zoomRange.max = "2.2";
    zoomRange.step = "0.05";
    zoomRange.value = String(imageZoom);
    const zoomValue = zoomWrap.createSpan({ cls: "image-position-value", text: imageZoom.toFixed(2) });
    zoomRange.oninput = () => {
      imageZoom = Number(zoomRange.value);
      zoomValue.setText(imageZoom.toFixed(2));
      refreshPreview();
    };

    new Setting(this.contentEl)
      .setName("属性")
      .addDropdown(d => {
        ["混沌","地","水","风","火","阳","阴"].forEach(v => d.addOption(v, v));
        d.setValue(element).onChange(v => element = v);
      });

    new Setting(this.contentEl)
      .setName("职业")
      .addDropdown(d => {
        ["破军","龙盾","岐黄","神纪","诡道"].forEach(v => d.addOption(v, v));
        d.setValue(profession).onChange(v => profession = v);
      });

    new Setting(this.contentEl)
      .setName("左下关键词")
      .addText(t => t.setValue(keywordLeft).setPlaceholder("可留空").onChange(v => keywordLeft = v));

    new Setting(this.contentEl)
      .setName("右下关键词")
      .addText(t => t.setValue(keywordRight).setPlaceholder("可留空").onChange(v => keywordRight = v));

    refreshPreview();

    const row = this.contentEl.createDiv({ cls: "modal-button-container" });
    new Setting(row)
      .addButton(b => b.setButtonText("取消").onClick(() => this.close()))
      .addButton(b => b.setButtonText("保存").setCta().onClick(async () => {
        if (!name.trim()) return new Notice("请输入密探名称");
        await this.onSave({
          ...(this.character || {}),
          id: this.character?.id || uid("char"),
          name: name.trim(),
          image,
          element,
          profession,
          keywordLeft: keywordLeft.trim(),
          keywordRight: keywordRight.trim(),
          imagePosX,
          imagePosY,
          imageZoom
        });
        this.close();
      }));
  }
}

class CharacterLibraryModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }
  onOpen() {
    this.render();
  }
  render() {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: "密探图鉴" });

    new Setting(this.contentEl)
      .setName("新增密探")
      .addButton(b => b.setButtonText("新增").setCta().onClick(() => {
        new CharacterModal(this.app, null, async c => {
          this.plugin.data.characters.push(c);
          await this.plugin.saveGachaData();
          this.render();
          this.plugin.view?.render();
        }).open();
      }));

    const grid = this.contentEl.createDiv({ cls: "library-grid" });

    for (const c of this.plugin.data.characters) {
      const card = grid.createDiv({ cls: "library-card" });
      const src = imageSrc(this.app, c.image);

      if (src) {
        const img = card.createEl("img", { cls: "library-avatar" });
        img.src = src;
        applyCharacterImageFocus(img, c);
      } else {
        card.createDiv({ cls: "library-avatar library-avatar-placeholder", text: "无图" });
      }

      card.createDiv({ cls: "character-name", text: c.name });

      const actions = card.createDiv({ cls: "library-card-actions" });
      new Setting(actions)
        .addButton(b => b.setButtonText("编辑").onClick((ev) => {
          ev.stopPropagation();
          new CharacterModal(this.app, c, async nc => {
            Object.assign(c, nc);
            delete c.note;
            await this.plugin.saveGachaData();
            this.render();
            this.plugin.view?.render();
          }).open();
        }))
        .addButton(b => b.setButtonText("删除").onClick((ev) => {
          ev.stopPropagation();
          new ConfirmModal(this.app, `确定删除「${c.name}」？`, async () => {
            this.plugin.data.characters = this.plugin.data.characters.filter(x => x.id !== c.id);
            for (const p of this.plugin.data.pools) {
              p.upCharacterIds = (p.upCharacterIds || []).filter(id => id !== c.id);
            }
            await this.plugin.saveGachaData();
            this.render();
            this.plugin.view?.render();
          }).open();
        }));

      card.onclick = () => {
        card.toggleClass("show-actions", !card.hasClass("show-actions"));
      };
    }
  }
}

class CharacterPickerModal extends Modal {
  constructor(app, plugin, selected, onSave) {
    super(app);
    this.plugin = plugin;
    this.selected = [...selected];
    this.onSave = onSave;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: "选择UP密探" });
    this.contentEl.createEl("p", {
      cls: "pool-details-hint",
      text: "数量不限。抽到这些密探算不歪，抽到密探图鉴中的其他密探自动算歪。"
    });

    const grid = this.contentEl.createDiv({ cls: "character-picker-grid" });

    for (const c of this.plugin.data.characters) {
      const card = grid.createDiv({ cls: "character-picker-card" });
      if (this.selected.includes(c.id)) card.addClass("is-selected");

      const src = imageSrc(this.app, c.image);
      if (src) {
        const img = card.createEl("img", { cls: "picker-avatar" });
        img.src = src;
        applyCharacterImageFocus(img, c);
      } else {
        card.createDiv({ cls: "picker-avatar picker-avatar-placeholder", text: "无图" });
      }

      card.createDiv({ cls: "character-picker-name", text: c.name });

      card.onclick = () => {
        const i = this.selected.indexOf(c.id);
        if (i >= 0) this.selected.splice(i, 1);
        else this.selected.push(c.id);
        card.toggleClass("is-selected", this.selected.includes(c.id));
      };
    }

    const row = this.contentEl.createDiv({ cls: "modal-button-container" });
    new Setting(row)
      .addButton(b => b.setButtonText("取消").onClick(() => this.close()))
      .addButton(b => b.setButtonText("确定").setCta().onClick(() => {
        this.onSave(this.selected);
        this.close();
      }));
  }
}

class RecordModal extends Modal {
  constructor(app, plugin, pool, record, onSave) {
    super(app);
    this.plugin = plugin;
    this.pool = pool;
    this.record = record;
    this.onSave = onSave;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: this.record ? "编辑招募记录" : "添加招募记录" });

    let pulls = this.record?.pulls ?? 1;
    let characterId = this.record?.characterId || this.plugin.data.characters?.[0]?.id || "";

    new Setting(this.contentEl)
      .setName("本次绝密出现在第几次招募")
      .addText(t => t
        .setValue(String(pulls))
        .setPlaceholder("1")
        .onChange(v => pulls = Math.max(1, parseInt(v) || 1)));

    const charSetting = new Setting(this.contentEl)
      .setName("密探")
      .setDesc("输入密探名字或拼音首字母搜索，例如输入 ZGL 可搜索“诸葛亮”。");
    const searchWrap = charSetting.controlEl.createDiv({ cls: "record-character-search" });
    const searchInput = searchWrap.createEl("input", { type: "text", placeholder: "搜索密探名字 / 首字母" });
    const results = searchWrap.createDiv({ cls: "record-character-results" });
    const selected = searchWrap.createDiv({ cls: "record-character-selected" });

    const drawSelected = () => {
      const c = this.plugin.data.characters.find(x => x.id === characterId);
      selected.setText(c ? `已选择：${c.name}` : "尚未选择密探");
    };
    const drawResults = () => {
      results.empty();
      const q = searchInput.value.trim().toUpperCase();
      const chars = this.plugin.data.characters.filter(c => {
        if (!q) return true;
        return c.name.toUpperCase().includes(q) || pinyinInitials(c.name).includes(q);
      }).slice(0, 20);
      for (const c of chars) {
        const row = results.createDiv({ cls: "record-character-result" });
        const src = imageSrc(this.app, c.image);
        if (src) {
          const img = row.createEl("img");
          img.src = src;
          applyCharacterImageFocus(img, c);
        }
        row.createSpan({ text: c.name });
        if (c.id === characterId) row.addClass("is-selected");
        row.onclick = () => {
          characterId = c.id;
          drawSelected();
          drawResults();
        };
      }
      if (!chars.length) results.createDiv({ cls: "pool-details-hint", text: "没有找到密探" });
    };
    searchInput.oninput = drawResults;
    drawSelected();
    drawResults();

    const row = this.contentEl.createDiv({ cls: "modal-button-container" });
    new Setting(row)
      .addButton(b => b.setButtonText("取消").onClick(() => this.close()))
      .addButton(b => b.setButtonText("保存").setCta().onClick(async () => {
        if (!characterId) return new Notice("请先在密探图鉴添加并选择密探");
        const r = {
          ...(this.record || {}),
          id: this.record?.id || uid("pull"),
          pulls,
          characterId,
          createdAt: this.record?.createdAt || Date.now()
        };
        delete r.note;
        r.isOffRate = this.plugin.isOffRate(this.pool, characterId);
        await this.onSave(r);
        this.close();
      }));
  }
}

class PoolModal extends Modal {
  constructor(app, plugin, pool, onSave) {
    super(app);
    this.plugin = plugin;
    this.pool = pool;
    this.onSave = onSave;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: this.pool ? "编辑卡池" : "新建卡池" });

    let name = this.pool?.name || "";
    let type = this.pool?.type || "up";
    let upCharacterIds = [...(this.pool?.upCharacterIds || [])];
    let cover = this.pool?.cover || "";
    let pityProgress = Math.max(0, Math.min(39, Number(this.pool?.pityProgress) || 0));
    const maxOrder = Math.max(0, ...this.plugin.data.pools.map(p => Number(p.sortOrder) || 0));
    let sortOrder = this.pool?.sortOrder ?? (maxOrder + 1);

    new Setting(this.contentEl)
      .setName("卡池名称")
      .addText(t => t.setValue(name).onChange(v => name = v));

    new Setting(this.contentEl)
      .setName("显示顺序")
      .setDesc("数字越小，显示位置越靠下；例如 3 在 2 上面，1 在最下面。")
      .addText(t => {
        t.inputEl.type = "number";
        t.inputEl.min = "1";
        t.inputEl.step = "1";
        t.setValue(String(sortOrder)).onChange(v => {
          sortOrder = Math.max(1, parseInt(v) || 1);
        });
      });

    new Setting(this.contentEl)
      .setName("当前已垫招募次数")
      .setDesc("上一次出绝密后，又招募了多少次但尚未出绝密。范围 0–39。比如第38次出绝密后又招募2次，这里填2。")
      .addText(t => {
        t.inputEl.type = "number";
        t.inputEl.min = "0";
        t.inputEl.max = "39";
        t.inputEl.step = "1";
        t.setValue(String(pityProgress)).onChange(v => {
          pityProgress = Math.max(0, Math.min(39, parseInt(v) || 0));
        });
      });

    new Setting(this.contentEl)
      .setName("卡池类型")
      .addDropdown(d => d
        .addOption("up", "UP池")
        .addOption("standard", "普池")
                .setValue(type)
        .onChange(v => {
          type = v;
          drawUpSetting();
        }));

    const upWrap = this.contentEl.createDiv();

    const drawUpSetting = () => {
      upWrap.empty();
      if (type !== "up") return;

      const upSetting = new Setting(upWrap)
        .setName("UP角色")
        .setDesc("只需设置UP密探，数量不限。其他密探默认来自整个密探图鉴。");

      const selectedWrap = upSetting.controlEl.createDiv({ cls: "pool-character-select" });
      const drawSelected = () => {
        selectedWrap.empty();
        if (!upCharacterIds.length) {
          selectedWrap.createDiv({ cls: "pool-details-hint", text: "尚未设置UP角色" });
          return;
        }
        for (const id of upCharacterIds) {
          const c = this.plugin.data.characters.find(x => x.id === id);
          if (c) selectedWrap.createDiv({ cls: "pool-character-option", text: c.name });
        }
      };
      drawSelected();

      upSetting.addButton(b => b.setButtonText("选择").onClick(() => {
        new CharacterPickerModal(this.app, this.plugin, upCharacterIds, ids => {
          upCharacterIds = ids;
          drawSelected();
        }).open();
      }));
    };

    drawUpSetting();

    const coverSetting = new Setting(this.contentEl)
      .setName("封面图片")
      .setDesc("图片会保存到 Vault/Gacha Tracker/images/，可随坚果云同步。");

    coverSetting.addButton(b => b.setButtonText(cover ? "更换图片" : "选择图片").onClick(async () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = async () => {
        const path = await importImage(this.app, input.files?.[0]);
        if (path) {
          cover = path;
          new Notice("封面已保存");
        }
      };
      input.click();
    }));

    const row = this.contentEl.createDiv({ cls: "modal-button-container" });
    new Setting(row)
      .addButton(b => b.setButtonText("取消").onClick(() => this.close()))
      .addButton(b => b.setButtonText("保存").setCta().onClick(async () => {
        if (!name.trim()) return new Notice("请输入卡池名称");
        if (type === "up" && !upCharacterIds.length) {
          return new Notice("UP池请至少选择1个UP角色");
        }

        await this.onSave({
          ...(this.pool || {}),
          id: this.pool?.id || uid("pool"),
          name: name.trim(),
          type,
          sortOrder,
          pityProgress,
          upCharacterIds: type === "up" ? upCharacterIds : [],
          records: this.pool?.records || [],
          cover
        });
        this.close();
      }));
  }
}

class PoolManageModal extends Modal {
  constructor(app, plugin, pool, onRefresh) {
    super(app);
    this.plugin = plugin;
    this.pool = pool;
    this.onRefresh = onRefresh;
  }
  onOpen() {
    this.contentEl.empty();
    this.contentEl.createEl("h2", { text: this.pool.name });

    const progress = Math.max(0, Math.min(39, Number(this.pool.pityProgress) || 0));
    this.contentEl.createDiv({
      cls: "pool-manage-pity",
      text: `当前已垫 ${progress} 次 · 距离40次保底还有 ${40 - progress} 次`
    });

    new Setting(this.contentEl)
      .setName("新增招募记录")
      .setDesc("记录本次出绝密时的招募次数。保存后当前垫招募次数会归零。")
      .addButton(b => b.setButtonText("添加").setCta().onClick(() => {
        new RecordModal(this.app, this.plugin, this.pool, null, async r => {
          this.pool.records.push(r);
          this.pool.pityProgress = 0;
          await this.plugin.saveGachaData();
          this.onRefresh();
          this.close();
        }).open();
      }));

    new Setting(this.contentEl)
      .setName("编辑卡池")
      .setDesc("修改卡池资料、排序、UP密探，以及当前已垫招募次数。")
      .addButton(b => b.setButtonText("编辑").onClick(() => {
        new PoolModal(this.app, this.plugin, this.pool, async p => {
          Object.assign(this.pool, p);
          await this.plugin.saveGachaData();
          this.onRefresh();
          this.close();
        }).open();
      }));

    new Setting(this.contentEl)
      .setName("删除卡池")
      .setDesc("会同时删除该卡池内的招募记录。")
      .addButton(b => b.setButtonText("删除").setWarning().onClick(() => {
        new ConfirmModal(this.app, `确定删除「${this.pool.name}」及其记录？`, async () => {
          this.plugin.data.pools = this.plugin.data.pools.filter(x => x.id !== this.pool.id);
          await this.plugin.saveGachaData();
          this.onRefresh();
          this.close();
        }).open();
      }));
  }
}

function newGuideRow(){return {cells:Array.from({length:5},()=>({text:'',color:''})),note:''};}
class GuideAgentModal extends Modal {
  constructor(app,plugin,id,onSave){super(app);this.plugin=plugin;this.id=id;this.onSave=onSave;}
  onOpen(){const el=this.contentEl;el.empty();el.createEl('h2',{text:'选择密探'});const input=el.createEl('input',{type:'search',placeholder:'姓名 / 拼音首字母',cls:'guide-search'});const results=el.createDiv({cls:'guide-results'});
    const choose=async id=>{await this.onSave(id);this.close();};
    const draw=()=>{results.empty();const q=input.value.trim().toUpperCase();for(const c of this.plugin.data.characters.filter(c=>!q||c.name.toUpperCase().includes(q)||pinyinInitials(c.name).includes(q))){const b=results.createEl('button',{cls:'guide-agent'});const src=imageSrc(this.app,c.image);if(src){const f=b.createDiv({cls:'guide-portrait'});const img=f.createEl('img');img.src=src;applyCharacterImageFocus(img,c);}b.createDiv({text:c.name});b.onclick=()=>choose(c.id);}if(!results.children.length)results.createDiv({text:'没有找到密探'});};input.oninput=draw;draw();el.createEl('button',{text:'清空此位置'}).onclick=()=>choose(null);
  }
}
class GuideCellModal extends Modal {
  constructor(app,cell,onSave){super(app);this.cell=cell;this.onSave=onSave;}
  onOpen(){const el=this.contentEl;el.empty();el.createEl('h2',{text:'编辑行动'});let color=this.cell.color||'';const input=el.createEl('textarea',{cls:'guide-search',placeholder:'例如 1⬆️、5A 或自由输入'});input.value=this.cell.text||'';const ops=el.createDiv({cls:'guide-bar'});for(const op of ['1','2','3','4','5','A','⬆️','⬇️','换行'])ops.createEl('button',{text:op}).onclick=()=>{input.value+=op==='换行'?'\n':op;};ops.createEl('button',{text:'退格'}).onclick=()=>{input.value=input.value.replace(/(?:[⬆⬇]\uFE0F?|[\s\S])$/u,'');};ops.createEl('button',{text:'清空文字'}).onclick=()=>{input.value='';};el.createEl('h4',{text:'背景颜色'});const palette=el.createDiv({cls:'guide-bar'});const status=el.createDiv({text:color||'无填色'});const setColor=c=>{color=c;status.setText(c||'无填色');};for(const c of ['','#f4a6a6','#b6e9ad','#a9c5f5','#f7dfa0','#d9b9ed','#efc6a8','#c6cbd3']){const b=palette.createEl('button',{text:c?'●':'无',attr:{'aria-label':c||'无填色'}});if(c){b.style.backgroundColor=c;b.style.color='#242424';}b.onclick=()=>setColor(c);}const custom=palette.createEl('input',{type:'color'});custom.value=color||'#ffffff';custom.oninput=()=>setColor(custom.value);el.createEl('button',{text:'保存',cls:'mod-cta'}).onclick=async()=>{await this.onSave({text:input.value,color});this.close();};}
}

class GuideExportModal extends Modal {
 constructor(app,plugin,guide){super(app);this.plugin=plugin;this.guide=guide;}
 onOpen(){const el=this.contentEl;el.empty();el.createEl('h2',{text:'导出攻略图片'});let mark='',style='none',base=null,canvas=null,file=null,closed=false;
 const status=el.createDiv({text:'正在加载预览…'});const preview=el.createDiv({cls:'guide-export-preview'});
 const share=el.createEl('button',{text:'分享 / 存储到相册',cls:'mod-cta'});const save=el.createEl('button',{text:'保存到笔记库'});share.disabled=save.disabled=true;
 let revision=0;
 const update=()=>{if(!base||closed)return;const rev=++revision;canvas=document.createElement('canvas');canvas.width=base.width;canvas.height=base.height;const ctx=canvas.getContext('2d');ctx.drawImage(base,0,0);this.watermark(ctx,canvas,mark,style);preview.empty();preview.appendChild(canvas);file=null;share.disabled=save.disabled=true;canvas.toBlob(blob=>{if(closed||rev!==revision)return;if(!blob){status.setText('PNG 生成失败');return;}file=new File([blob],(this.guide.name||'攻略').replace(/[\\/:*?"<>|]/g,'_')+'.png',{type:'image/png'});share.disabled=save.disabled=false;status.setText('预览已更新');},'image/png');};
 new Setting(el).setName('水印内容').addText(t=>t.onChange(v=>{mark=v;update();}));
 new Setting(el).setName('水印样式').addDropdown(d=>{for(const [v,n] of [['none','无水印'],['left','左下'],['right','右下'],['diagonal','斜向平铺']])d.addOption(v,n);d.setValue(style).onChange(v=>{style=v;update();});});
 share.onclick=async()=>{if(!file)return;try{if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){await navigator.share({files:[file]});}else{status.setText('此设备不支持图片分享，请保存到笔记库后打开图片并使用系统分享。');}}catch(e){if(e.name!=='AbortError')status.setText('分享失败，请使用笔记库保存：'+e.message);}};
 save.onclick=async()=>{if(!file)return;const current=file;try{const folder='Gacha Tracker/攻略导出';await ensureFolder(this.app,folder);const path=folder+'/'+Date.now()+'-'+current.name;await this.app.vault.createBinary(path,await current.arrayBuffer());status.setText('已保存：'+path);}catch(e){status.setText('保存失败：'+e.message);}};
 this.stopPreview=()=>{closed=true;};this.draw('','none').then(c=>{base=c;update();}).catch(e=>status.setText('预览失败：'+e.message));
 }
 onClose(){this.stopPreview?.();}
 watermark(ctx,canvas,mark,style){const H=canvas.height,W=canvas.width-40,pad=20;
 if(mark.trim()&&style!=='none'){ctx.save();ctx.font='24px sans-serif';ctx.fillStyle='#333';ctx.globalAlpha=style==='diagonal'?.13:.55;ctx.textBaseline='middle';if(style==='diagonal'){ctx.translate(canvas.width/2,H/2);ctx.rotate(-Math.PI/6);ctx.textAlign='center';const span=Math.hypot(canvas.width,H),step=Math.max(220,ctx.measureText(mark).width+80);for(let yy=-span;yy<span;yy+=150)for(let xx=-span;xx<span;xx+=step)ctx.fillText(mark,xx,yy);}else{ctx.textAlign=style==='left'?'left':'right';ctx.fillText(mark,style==='left'?pad:canvas.width-pad,H-12,W);}ctx.restore();}}
 async draw(mark,style){const g=this.guide,canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');const widths=[88,160,160,160,160,160,260],W=widths.reduce((a,b)=>a+b,0),pad=20,header=250,title=72;
 const wrap=(text,w)=>{const lines=[];for(const part of String(text||'').split('\n')){let line='';for(const ch of part){if(line&&ctx.measureText(line+ch).width>w){lines.push(line);line='';}line+=ch;}lines.push(line);}return lines;};
 ctx.font='22px sans-serif';const heights=g.rows.map(r=>Math.max(76,...r.cells.map(c=>wrap(c.text,140).length*30+20),wrap(r.note,240).length*30+20));const H=title+header+heights.reduce((a,b)=>a+b,0)+pad*2; if(H>16000)throw Error('攻略过长，请分段导出');canvas.width=W+pad*2;canvas.height=H;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,H);ctx.fillStyle='#222';ctx.font='bold 30px sans-serif';ctx.textAlign='center';ctx.fillText(g.name,canvas.width/2,44,W);let y=title;
 const box=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);ctx.strokeStyle='#c4c4c4';ctx.strokeRect(x+.5,y+.5,w-1,h-1);};
 const text=(v,x,y,w,h)=>{ctx.font='22px sans-serif';ctx.fillStyle='#222';ctx.textAlign='center';ctx.textBaseline='middle';const lines=wrap(v,w-16);lines.forEach((l,i)=>ctx.fillText(l,x+w/2,y+h/2+(i-(lines.length-1)/2)*30,w-12));};
 let x=pad;for(let i=0;i<7;i++){const w=widths[i];box(x,y,w,header,'#f1f1f1');if(i===0||i===6){text(i===0?'回合':'备注',x,y,w,header);}else{const c=this.plugin.data.characters.find(c=>c.id===g.agents[i-1]);const src=imageSrc(this.app,c?.image);if(src){const img=new Image();await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(Error('无法读取密探图片：'+c.name));img.src=src;});const h=header-36,z=Number(c.imageZoom)||1.4,px=(c.imagePosX??50)/100,py=(c.imagePosY??18)/100,scale=this.guide.fullPortrait!==false?Math.min(w/img.naturalWidth,h/img.naturalHeight):Math.max(w/img.naturalWidth,h/img.naturalHeight)*z,dw=img.naturalWidth*scale,dh=img.naturalHeight*scale;ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();ctx.drawImage(img,x+(w-dw)*(this.guide.fullPortrait!==false?.5:px),y+(h-dh)*(this.guide.fullPortrait!==false?.5:py),dw,dh);ctx.restore();}text(c?.name||'',x,y+header-36,w,36);}x+=w;}
 y+=header;g.rows.forEach((r,i)=>{let x=pad,h=heights[i];const values=[String(i+1),...r.cells.map(c=>c.text),r.note];values.forEach((v,j)=>{const w=widths[j];box(x,y,w,h,j>0&&j<6?r.cells[j-1].color||'#fff':'#fff');text(v,x,y,w,h);x+=w;});y+=h;});
 this.watermark(ctx,canvas,mark,style);return canvas;
 }
}

class GachaView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.openPools = new Set();
    this.editPools = new Set();
    this.filter = "all";
    this.section = "tracker";
    plugin.view = this;
  }
  getViewType() { return VIEW_TYPE_GACHA; }
  getDisplayText() { return "Gacha Tracker"; }
  async onOpen() { this.render(); }
  async onClose() {}

  render() {
    const root = this.containerEl.children[1];
    root.empty();
    root.addClass("gacha-root", "gacha-ipad");

    const top = root.createDiv({ cls: "gacha-top" });
    top.createDiv({ cls: "gacha-title", text: "Gacha Tracker" });

    const nav = top.createDiv({ cls: "gacha-section-tabs" });
    [["tracker","招募记录"],["dex","密探图鉴"],["guide","关卡攻略"]].forEach(([value, label]) => {
      const btn = nav.createEl("button", { text: label });
      if (this.section === value) btn.addClass("is-active");
      btn.onclick = () => {
        this.section = value;
        this.render();
      };
    });

    if (this.section === "dex") {
      this.renderDex(root);
      return;
    }

    if(this.section === "guide") { this.renderGuides(root); return; }
    this.renderTracker(root);
  }

  renderGuides(root) {
    const guides = this.plugin.data.guides;
    const save = async () => { await this.plugin.saveGachaData(); };
    const refresh = async () => { await save(); this.render(); };
    const bar = root.createDiv({cls:'guide-bar'});
    const select = bar.createEl('select');
    if (!guides.length) select.createEl('option',{text:'暂无攻略',value:''});
    for (const g of guides) select.createEl('option',{text:g.name,value:g.id});
    const g = guides.find(x=>x.id===this.guideId) || guides[0];
    select.value = g?.id || '';
    select.onchange=()=>{this.guideId=select.value;this.render();};
    bar.createEl('button',{text:'新建攻略',cls:'mod-cta'}).onclick=async()=>{
      const item={id:uid('guide'),name:'新关卡攻略',agents:Array(5).fill(null),rows:[newGuideRow()]};
      guides.unshift(item);this.guideId=item.id;this.guideReading=false;await refresh();
    };
    if(!g)return;
    const reading=!!this.guideReading;
    bar.createEl('button',{text:reading?'切换编辑':'切换阅读'}).onclick=()=>{this.guideReading=!reading;this.render();};
    bar.createEl('button',{text:'导出图片'}).onclick=()=>new GuideExportModal(this.app,this.plugin,g).open();
    if(!reading){
    bar.createEl('button',{text:g.fullPortrait!==false?'图片：完整显示':'图片：图鉴取景'}).onclick=async()=>{g.fullPortrait=g.fullPortrait===false;await refresh();};
    const name=bar.createEl('input',{type:'text',placeholder:'关卡名称'});name.value=g.name;
    name.onchange=async()=>{g.name=name.value.trim()||'未命名攻略';select.selectedOptions[0].textContent=g.name;await save();};
    bar.createEl('button',{text:'删除攻略'}).onclick=()=>new ConfirmModal(this.app,'确定删除这份攻略？',async()=>{this.plugin.data.guides=guides.filter(x=>x.id!==g.id);this.guideId=null;await refresh();}).open();
    }
    const scroll=root.createDiv({cls:'guide-scroll'});
    const table=scroll.createEl('table',{cls:'guide-table'});
    const head=table.createEl('thead').createEl('tr');head.createEl('th',{text:'回合'});
    for(let i=0;i<5;i++){
      const th=head.createEl('th',{cls:'guide-agent-head'});const c=this.plugin.data.characters.find(x=>x.id===g.agents[i]);
      const btn=th.createEl(reading?'div':'button',{cls:'guide-agent guide-header-agent'});
      const src=imageSrc(this.app,c?.image);
      if(src){const frame=btn.createDiv({cls:'guide-portrait'});const img=frame.createEl('img');img.src=src;if(g.fullPortrait!==false){img.style.setProperty('object-fit','contain','important');img.style.setProperty('object-position','center','important');img.style.transform='none';}else{applyCharacterImageFocus(img,c);img.style.setProperty('object-position',img.style.objectPosition,'important');}}
      btn.createDiv({text:c?.name||`选择密探 ${i+1}`});
      if(!reading)btn.onclick=()=>new GuideAgentModal(this.app,this.plugin,g.agents[i],async id=>{g.agents[i]=id;await refresh();}).open();
    }
    head.createEl('th',{text:'备注'});
    const body=table.createEl('tbody');
    g.rows.forEach((row,i)=>{
      const tr=body.createEl('tr');const round=tr.createEl('td',{cls:'guide-round',text:String(i+1)});
      if(!reading)round.createEl('button',{text:'−',attr:{'aria-label':'删除此回合'}}).onclick=()=>new ConfirmModal(this.app,`删除第 ${i+1} 回合？`,async()=>{g.rows.splice(i,1);await refresh();}).open();
      row.cells.forEach((cell,j)=>{
        const td=tr.createEl('td');if(cell.color){td.style.backgroundColor=cell.color;td.style.color='#242424';}
        const b=td.createEl(reading?'div':'button',{cls:'guide-cell',text:cell.text||(reading?'':'＋')});
        if(!reading)b.onclick=()=>new GuideCellModal(this.app,cell,async value=>{row.cells[j]=value;await refresh();}).open();
      });
      if(reading){tr.createEl('td',{cls:'guide-note-read',text:row.note||''});return;}
      const note=tr.createEl('td').createEl('textarea',{placeholder:'备注'});note.value=row.note||'';note.onchange=async()=>{row.note=note.value;await save();};
    });
    if(!reading)root.createEl('button',{text:'＋ 新增回合',cls:'guide-add mod-cta'}).onclick=async()=>{g.rows.push(newGuideRow());await refresh();};
  }

  renderTracker(root) {
    const data = this.plugin.data;
    const allRecords = data.pools.flatMap(p => p.records || []);
    const ssr = allRecords.length;
    const recordedPulls = allRecords.reduce((s, r) => s + Number(r.pulls || 0), 0);
    const pendingPulls = data.pools.reduce((s, p) => s + Math.max(0, Math.min(39, Number(p.pityProgress) || 0)), 0);
    const pulls = recordedPulls + pendingPulls;

    const upPools = data.pools.filter(p => p.type === "up");
    const upEntries = upPools.flatMap(p => (p.records || []).map(r => ({ pool: p, record: r })));
    const off = upEntries.filter(x => this.plugin.isOffRate(x.pool, x.record.characterId)).length;
    const onRate = upEntries.length ? ((upEntries.length - off) / upEntries.length * 100) : 0;

    const actions = root.createDiv({ cls: "gacha-actions gacha-actions-under-title" });
    new Setting(actions)
      .addButton(b => b.setButtonText("新建卡池").setCta().onClick(() => {
        new PoolModal(this.app, this.plugin, null, async p => {
          data.pools.push(p);
          await this.plugin.saveGachaData();
          this.render();
        }).open();
      }));

    const dash = root.createDiv({ cls: "dashboard" });
    const stats = dash.createDiv({ cls: "dashboard-big-stats" });

    [["总招募次数", pulls], ["绝密记录", ssr], ["平均每个绝密", ssr ? pulls / ssr : 0]].forEach(([label, val]) => {
      const s = stats.createDiv({ cls: "big-stat" });
      s.createDiv({
        cls: "big-value",
        text: typeof val === "number" && !Number.isInteger(val) ? val.toFixed(1) : String(val)
      });
      s.createDiv({ cls: "big-label", text: label });
    });

    const highlights = dash.createDiv({ cls: "dashboard-highlights" });
    const h = highlights.createDiv({ cls: "highlight-card" });
    h.createDiv({ cls: "highlight-title", text: "UP池不歪率" });
    h.createDiv({ cls: "highlight-main", text: `${onRate.toFixed(1)}%` });
    h.createDiv({
      cls: "highlight-sub",
      text: upEntries.length ? `共 ${upEntries.length} 次绝密，歪 ${off} 次` : "暂无UP池绝密记录"
    });

    const tabs = root.createDiv({ cls: "gacha-filter-tabs" });
    [["all","全部"],["up","UP池"],["standard","普池"]].forEach(([v,t]) => {
      const b = tabs.createEl("button", { text: t });
      if (this.filter === v) b.addClass("is-active");
      b.onclick = () => {
        this.filter = v;
        this.render();
      };
    });

    const section = root.createDiv({ cls: "pool-list-section" });
    const pools = data.pools
      .filter(p => this.filter === "all" || p.type === this.filter)
      .slice()
      .sort((a, b) => (Number(b.sortOrder) || 0) - (Number(a.sortOrder) || 0));

    if (!pools.length) {
      section.createDiv({ cls: "gacha-empty-inline", text: "还没有卡池，点击“新建卡池”开始记录。" });
    }

    for (const p of pools) this.renderPool(section, p);
  }

  renderDex(root) {
    const header = root.createDiv({ cls: "dex-header" });
    const titleWrap = header.createDiv();
    titleWrap.createEl("h2", { text: "密探图鉴" });
    titleWrap.createDiv({ cls: "dex-subtitle", text: `共 ${this.plugin.data.characters.length} 位密探` });

    const add = header.createEl("button", { text: "新增密探", cls: "mod-cta" });
    add.onclick = () => {
      new CharacterModal(this.app, null, async c => {
        this.plugin.data.characters.unshift(c);
        await this.plugin.saveGachaData();
        this.render();
      }).open();
    };

    const grid = root.createDiv({ cls: "dex-grid" });

    if (!this.plugin.data.characters.length) {
      grid.createDiv({ cls: "gacha-empty-inline", text: "图鉴还没有密探，点击“新增密探”开始添加。" });
      return;
    }

    for (const c of this.plugin.data.characters) {
      const card = grid.createDiv({ cls: "dex-card" });
      const frame = card.createDiv({ cls: "dex-image-frame" });
      const src = imageSrc(this.app, c.image);

      if (src) {
        const img = frame.createEl("img", { cls: "dex-image" });
        img.src = src;
        applyCharacterImageFocus(img, c);
      } else {
        frame.createDiv({ cls: "dex-image dex-image-placeholder", text: "暂无图片" });
      }

      frame.createDiv({ cls: "dex-badge dex-element", text: c.element || "未设属性" });
      frame.createDiv({ cls: "dex-badge dex-profession", text: c.profession || "未设职业" });

      if (c.keywordLeft) {
        frame.createDiv({ cls: "dex-keyword dex-keyword-left", text: c.keywordLeft });
      }
      if (c.keywordRight) {
        frame.createDiv({ cls: "dex-keyword dex-keyword-right", text: c.keywordRight });
      }

      card.createDiv({ cls: "dex-name", text: c.name });

      const actions = card.createDiv({ cls: "dex-actions" });
      const edit = actions.createEl("button", { text: "编辑" });
      edit.onclick = (ev) => {
        ev.stopPropagation();
        new CharacterModal(this.app, c, async nc => {
          Object.assign(c, nc);
          await this.plugin.saveGachaData();
          this.render();
        }).open();
      };

      const del = actions.createEl("button", { text: "删除" });
      del.onclick = (ev) => {
        ev.stopPropagation();
        new ConfirmModal(this.app, `确定删除「${c.name}」？`, async () => {
          this.plugin.data.characters = this.plugin.data.characters.filter(x => x.id !== c.id);
          for (const p of this.plugin.data.pools) {
            p.upCharacterIds = (p.upCharacterIds || []).filter(id => id !== c.id);
          }
          await this.plugin.saveGachaData();
          this.render();
        }).open();
      };

      card.onclick = () => {
        card.toggleClass("show-actions", !card.hasClass("show-actions"));
      };
    }
  }

  renderPool(parent, pool) {
    const box = parent.createDiv({ cls: "pool-box" });
    const mainRow = box.createDiv({ cls: "pool-main-row" });
    const hero = mainRow.createDiv({ cls: "pool-hero" });
    const cover = hero.createDiv({ cls: "pool-cover" });

    const src = imageSrc(this.app, pool.cover);
    if (src) cover.style.backgroundImage = `url("${src}")`;

    const overlay = hero.createDiv({ cls: "pool-overlay" });
    overlay.createDiv({
      cls: "pool-type-badge",
      text: pool.type === "up" ? "UP池" : "普池"
    });
    overlay.createDiv({ cls: "pool-name", text: pool.name });

    const records = pool.records || [];
    const pityProgress = Math.max(0, Math.min(39, Number(pool.pityProgress) || 0));
    const poolTotal = records.reduce((s,r)=>s+Number(r.pulls||0),0) + pityProgress;
    overlay.createDiv({
      cls: "pool-stats",
      text: `${records.length} 次绝密 · ${poolTotal} 次招募`
    });
    overlay.createDiv({
      cls: "pool-pity",
      text: `距离40次保底还有 ${40 - pityProgress} 次`
    });

    hero.onclick = () => {
      if (this.openPools.has(pool.id)) this.openPools.delete(pool.id);
      else this.openPools.add(pool.id);
      this.render();
    };

    const editWrap = mainRow.createDiv({ cls: "pool-side-edit" });
    const editButton = editWrap.createEl("button", { text: "编辑", cls: "mod-cta" });
    editButton.onclick = (ev) => {
      ev.stopPropagation();
      if (this.editPools.has(pool.id)) this.editPools.delete(pool.id);
      else this.editPools.add(pool.id);
      this.render();
    };

    if (this.editPools.has(pool.id)) {
      const editor = box.createDiv({ cls: "pool-inline-editor" });
      editor.createDiv({ cls: "pool-details-head", text: "编辑卡池" });

      let name = pool.name;
      let sortOrder = Number(pool.sortOrder) || 1;
      let pityProgress = Math.max(0, Math.min(39, Number(pool.pityProgress) || 0));

      new Setting(editor).setName("卡池名称")
        .addText(t => t.setValue(name).onChange(v => name = v));

      new Setting(editor).setName("显示顺序")
        .setDesc("数字越小越靠下。")
        .addText(t => {
          t.inputEl.type = "number";
          t.setValue(String(sortOrder)).onChange(v => sortOrder = Math.max(1, parseInt(v) || 1));
        });

      new Setting(editor).setName("当前已垫招募次数")
        .setDesc(`距离40次保底还有 ${40 - pityProgress} 次`)
        .addText(t => {
          t.inputEl.type = "number";
          t.inputEl.min = "0";
          t.inputEl.max = "39";
          t.setValue(String(pityProgress)).onChange(v => pityProgress = Math.max(0, Math.min(39, parseInt(v) || 0)));
        });

      if (pool.type === "up") {
        new Setting(editor).setName("UP密探")
          .setDesc((pool.upCharacterIds || []).map(id => this.plugin.data.characters.find(c => c.id === id)?.name).filter(Boolean).join("、") || "尚未设置")
          .addButton(b => b.setButtonText("选择").onClick(() => {
            new CharacterPickerModal(this.app, this.plugin, pool.upCharacterIds || [], async ids => {
              pool.upCharacterIds = ids;
              await this.plugin.saveGachaData();
              this.render();
            }).open();
          }));
      }

      new Setting(editor).setName("新增招募记录")
        .addButton(b => b.setButtonText("添加").setCta().onClick(() => {
          new RecordModal(this.app, this.plugin, pool, null, async r => {
            pool.records.push(r);
            pool.pityProgress = 0;
            await this.plugin.saveGachaData();
            this.render();
          }).open();
        }));

      const buttons = editor.createDiv({ cls: "pool-inline-editor-buttons" });
      buttons.createEl("button", { text: "保存", cls: "mod-cta" }).onclick = async () => {
        pool.name = name.trim() || pool.name;
        pool.sortOrder = sortOrder;
        pool.pityProgress = pityProgress;
        await this.plugin.saveGachaData();
        this.editPools.delete(pool.id);
        this.render();
      };
      buttons.createEl("button", { text: "删除卡池" }).onclick = () => {
        new ConfirmModal(this.app, `确定删除「${pool.name}」及其记录？`, async () => {
          this.plugin.data.pools = this.plugin.data.pools.filter(x => x.id !== pool.id);
          await this.plugin.saveGachaData();
          this.render();
        }).open();
      };
    }

    if (pool.type === "up" && (pool.upCharacterIds || []).length) {
      const line = box.createDiv({ cls: "pool-characters-line" });
      line.createDiv({ cls: "up-label", text: "UP" });
      for (const id of pool.upCharacterIds || []) {
        const c = this.plugin.data.characters.find(x => x.id === id);
        if (c) line.createDiv({ cls: "character-chip", text: c.name });
      }
    }

    if (this.openPools.has(pool.id)) {
      const details = box.createDiv({ cls: "pool-details is-open" });
      details.createDiv({ cls: "pool-details-head", text: "招募记录" });

      const list = details.createDiv({ cls: "pool-records" });

      if (!records.length) {
        list.createDiv({ cls: "pool-details-hint", text: "暂无记录" });
      }

      records.forEach((r, i) => {
        const c = this.plugin.data.characters.find(x => x.id === r.characterId);
        const off = this.plugin.isOffRate(pool, r.characterId);

        const card = list.createDiv({ cls: "pull-card" });
        if (off) card.addClass("is-off");

        card.createDiv({ cls: "pull-index", text: `#${i + 1}` });

        const avatarWrap = card.createDiv({ cls: "pull-avatar-wrap" });
        const csrc = imageSrc(this.app, c?.image);

        if (csrc) {
          const img = avatarWrap.createEl("img", { cls: "pull-avatar" });
          img.src = csrc;
          applyCharacterImageFocus(img, c);
        } else {
          avatarWrap.createDiv({ cls: "pull-avatar pull-avatar-placeholder", text: "无图" });
        }

        card.createDiv({ cls: "pull-character", text: c?.name || "未知角色" });
        card.createDiv({ cls: "pull-meta", text: String(r.pulls) });

        if (off) card.createDiv({ cls: "off-badge", text: "歪" });

        const smallActions = card.createDiv({ cls: "pull-actions-compact" });
        const edit = smallActions.createEl("button", { text: "编辑" });
        edit.onclick = (ev) => {
          ev.stopPropagation();
          new RecordModal(this.app, this.plugin, pool, r, async nr => {
            Object.assign(r, nr);
            await this.plugin.saveGachaData();
            this.render();
          }).open();
        };

        const del = smallActions.createEl("button", { text: "删除" });
        del.onclick = (ev) => {
          ev.stopPropagation();
          new ConfirmModal(this.app, "确定删除这条记录？", async () => {
            pool.records = pool.records.filter(x => x.id !== r.id);
            await this.plugin.saveGachaData();
            this.render();
          }).open();
        };

        card.onclick = () => {
          card.toggleClass("show-actions", !card.hasClass("show-actions"));
        };
      });
    }
  }
}

class GachaSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    this.containerEl.empty();
    this.containerEl.createEl("h2", { text: "Gacha Tracker" });
    new Setting(this.containerEl)
      .setName("打开记录器")
      .setDesc("在 Obsidian 侧栏打开 Gacha Tracker。")
      .addButton(b => b.setButtonText("打开").setCta().onClick(() => this.plugin.activateView()));
  }
}

class GachaTrackerPlugin extends Plugin {
  async onload() {
    this.data = await super.loadData();
    this.data = this.migrate(this.data);
    await this.saveGachaData();

    this.registerView(VIEW_TYPE_GACHA, leaf => new GachaView(leaf, this));
    this.addRibbonIcon("dice-5", "Gacha Tracker", () => this.activateView());
    this.addCommand({
      id: "open-gacha-tracker",
      name: "打开 Gacha Tracker",
      callback: () => this.activateView()
    });
    this.addSettingTab(new GachaSettingTab(this.app, this));
  }

  migrate(d) {
    d = d && typeof d === "object" ? d : {};
    const out = {
      version: 8,
      guides: Array.isArray(d.guides) ? d.guides : [],
      characters: Array.isArray(d.characters) ? d.characters : [],
      pools: Array.isArray(d.pools) ? d.pools : []
    };

    const byName = new Map(out.characters.map(c => [c.name, c]));

    for (const c of out.characters) {
      if (typeof c.image !== "string") c.image = "";
      if (typeof c.element !== "string" || !c.element) c.element = "混沌";
      if (typeof c.profession !== "string" || !c.profession) c.profession = "破军";
      if (typeof c.keywordLeft !== "string") c.keywordLeft = "";
      if (typeof c.keywordRight !== "string") c.keywordRight = "";
      if (!Number.isFinite(Number(c.imagePosX))) c.imagePosX = 50;
      if (!Number.isFinite(Number(c.imagePosY))) c.imagePosY = 18;
      if (!Number.isFinite(Number(c.imageZoom))) c.imageZoom = 1.4;
      delete c.note;
      delete c.notes;
      delete c.remark;
    }

    for (let poolIndex = 0; poolIndex < out.pools.length; poolIndex++) {
      const p = out.pools[poolIndex];
      p.id = p.id || uid("pool");
      p.type = p.type || "up";
      if (!Number.isFinite(Number(p.pityProgress))) p.pityProgress = 0;
      p.pityProgress = Math.max(0, Math.min(39, Math.floor(Number(p.pityProgress) || 0)));
      if (!Number.isFinite(Number(p.sortOrder)) || Number(p.sortOrder) < 1) {
        p.sortOrder = poolIndex + 1;
      } else {
        p.sortOrder = Math.max(1, Math.floor(Number(p.sortOrder)));
      }
      if (p.type === "other") p.type = "standard";
      p.records = Array.isArray(p.records) ? p.records : [];

      if (Array.isArray(p.characters)) {
        p.characterIds = Array.isArray(p.characterIds) ? p.characterIds : [];
        for (const old of p.characters) {
          const existing = byName.get(old.name);
          const nc = existing || {
            id: uid("char"),
            name: old.name,
            image: "",
            element: "混沌",
            profession: "破军",
            keywordLeft: "",
            keywordRight: ""
          };
          if (!existing) {
            out.characters.push(nc);
            byName.set(nc.name, nc);
          }
          if (!p.characterIds.includes(nc.id)) p.characterIds.push(nc.id);
        }
      }

      if (!Array.isArray(p.upCharacterIds)) {
        // 兼容旧版：旧 UP 池里的“卡池角色”就是以前默认的 UP 名单。
        p.upCharacterIds = p.type === "up" && Array.isArray(p.characterIds)
          ? [...p.characterIds]
          : [];
      }

      p.upCharacterIds = p.upCharacterIds.filter(id => out.characters.some(c => c.id === id));

      p.records = p.records.map(r => {
        const nr = {
          ...r,
          id: r.id || uid("pull"),
          createdAt: r.createdAt || Date.now()
        };
        delete nr.note;
        return nr;
      });

      delete p.characters;
      delete p.characterIds;
    }

    return out;
  }

  isOffRate(pool, characterId) {
    if (!pool || pool.type !== "up") return false;
    const up = Array.isArray(pool.upCharacterIds) ? pool.upCharacterIds : [];
    if (!up.length) return false;
    return !up.includes(characterId);
  }

  async activateView() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_GACHA);
    if (leaves.length) return this.app.workspace.revealLeaf(leaves[0]);

    const leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE_GACHA, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async saveGachaData() {
    await super.saveData(this.data);
  }
}

module.exports = GachaTrackerPlugin;
