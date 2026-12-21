<script setup>
import {
  ref,
  reactive,
  computed,
  watch,
  nextTick,
  onUnmounted,
  onMounted,
  inject,
} from 'vue';
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  matchedRouteKey,
} from 'vue-router';
import { pageIdentity } from '@/utils/pageIdentity.js';
import { ElMessage, ElDialog, ElMessageBox } from 'element-plus';
import {
  createCommunityPost,
  editCommunityPost,
  fetchCommunityPostDetail,
} from '@/api/community.api.js';
import { uploadImage } from '@/api/submission.api.js';
import { useAuthStore } from '@/store/useAuthStore.js';
import {
  deleteDraft,
  hasPollDraft,
  isBlankDraft,
  loadDraft,
  saveDraft,
} from '@/utils/postDraft.js';
import AppIcon from '@/components/base/AppIcon.vue';
import DishPicker from './DishPicker.vue';

const MAX_POLL_OPTIONS = 6;
const QUICK_EMOJIS = [
  '😋',
  '🤤',
  '🍲',
  '🍜',
  '🍚',
  '🥟',
  '🥩',
  '🍗',
  '🧋',
  '☕',
  '🍰',
  '🍓',
  '🔥',
  '❤️',
  '👍',
  '✨',
  '🎉',
  '🤔',
  '😭',
  '🙏',
];

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false,
  },
  editPost: { type: Object, default: null },
  initialData: {
    type: Object,
    default: () => ({}),
  },
});

const emit = defineEmits(['update:modelValue', 'created', 'edited']);

const auth = useAuthStore();
const submitting = ref(false);
const fileInputRef = ref(null);
const contentInputRef = ref(null);
const dishSectionRef = ref(null);
const linkedDish = ref(null);
const dishHighlight = ref(false);
const emojiOpen = ref(false);
const requestId = ref(crypto.randomUUID());
const editRevision = ref(null),
  conflict = ref(false),
  editFailure = ref('');
let openedOwner = '',
  operationEpoch = 0;
const isCurrent = (epoch, owner) =>
  epoch === operationEpoch && props.modelValue && owner === ownerId();
let submittedPayload = null;
const restoredDraft = ref(false);
const draftStatus = ref('');
const draftMessage = ref('');
const hydrating = ref(false);
const exitOpen = ref(false);
const savingExit = ref(false);
let pendingExit = null;
let exitApproved = false;
const serviceOrigin =
  typeof window !== 'undefined' ? window.location.origin : 'foodtime';
const ownerId = () => auth.user?.id || null;

const form = reactive({
  title: '',
  content: '',
});

// 存储已选择的图片项：{ id, file?, previewUrl }
const formImages = ref([]);

// 投票状态：confirmedPoll 保存已确认的 { question, options: string[] }
const confirmedPoll = ref(null);
const pollEditorOpen = ref(false);
const draftPollQuestion = ref('');
const draftPollOptions = ref(['', '']);
const pollError = ref('');

const isPollLocked = computed(() =>
  Boolean(props.editPost?.pollLocked || props.editPost?.status === 'approved'),
);

const canSubmitWithoutImages = computed(() =>
  Boolean(confirmedPoll.value || props.editPost?.repostOfId),
);

function normalizePollInput(poll) {
  if (!poll || typeof poll !== 'object') return null;
  const question = String(poll.question || '').trim();
  const options = Array.isArray(poll.options)
    ? poll.options
        .map((opt) =>
          typeof opt === 'string'
            ? opt.trim()
            : String(opt?.label || '').trim(),
        )
        .filter(Boolean)
    : [];
  if (!question && options.length === 0) return null;
  return { question, options };
}

function resetPollState(initialPoll = null) {
  const normalized = normalizePollInput(initialPoll);
  confirmedPoll.value =
    normalized && normalized.question && normalized.options.length >= 2
      ? normalized
      : null;
  pollEditorOpen.value = false;
  draftPollQuestion.value = '';
  draftPollOptions.value = ['', ''];
  pollError.value = '';
}

function openPollEditor() {
  if (isPollLocked.value) return;
  pollError.value = '';
  if (confirmedPoll.value) {
    draftPollQuestion.value = confirmedPoll.value.question;
    draftPollOptions.value = [...confirmedPoll.value.options];
    while (draftPollOptions.value.length < 2) draftPollOptions.value.push('');
  } else {
    draftPollQuestion.value = '';
    draftPollOptions.value = ['', ''];
  }
  emojiOpen.value = false;
  pollEditorOpen.value = true;
}

function togglePollEditor() {
  if (isPollLocked.value) return;
  if (pollEditorOpen.value) {
    cancelPollEditor();
  } else {
    openPollEditor();
  }
}

function addPollOption() {
  if (draftPollOptions.value.length >= MAX_POLL_OPTIONS) return;
  draftPollOptions.value.push('');
  pollError.value = '';
}

function removePollOption(index) {
  if (draftPollOptions.value.length <= 2) return;
  draftPollOptions.value.splice(index, 1);
  pollError.value = '';
}

function cancelPollEditor() {
  pollEditorOpen.value = false;
  pollError.value = '';
  draftPollQuestion.value = '';
  draftPollOptions.value = ['', ''];
}

function validateEditorPoll() {
  const question = draftPollQuestion.value.trim();
  if (!question) {
    return { error: '请填写投票主题' };
  }
  if (question.length > 60) {
    return { error: '投票主题最多 60 字' };
  }
  const options = draftPollOptions.value.map((o) => o.trim()).filter(Boolean);
  if (options.length < 2) {
    return { error: '请至少填写 2 个有效选项' };
  }
  if (options.length > MAX_POLL_OPTIONS) {
    return { error: `最多支持 ${MAX_POLL_OPTIONS} 个选项` };
  }
  for (const option of options) {
    if (option.length > 40) {
      return { error: '单个选项最多 40 字' };
    }
  }
  if (new Set(options).size !== options.length) {
    return { error: '投票选项不能重复' };
  }
  return { poll: { question, options } };
}

function confirmPollEditor() {
  const result = validateEditorPoll();
  if (result.error) {
    pollError.value = result.error;
    return false;
  }
  confirmedPoll.value = result.poll;
  pollEditorOpen.value = false;
  pollError.value = '';
  return true;
}

function removeConfirmedPoll() {
  if (isPollLocked.value) return;
  confirmedPoll.value = null;
  cancelPollEditor();
}

function currentDraftPoll() {
  if (confirmedPoll.value) {
    return {
      question: confirmedPoll.value.question,
      options: [...confirmedPoll.value.options],
    };
  }
  if (pollEditorOpen.value) {
    const candidate = {
      question: draftPollQuestion.value.trim(),
      options: draftPollOptions.value.map((o) => o.trim()).filter(Boolean),
    };
    if (hasPollDraft(candidate)) return candidate;
  }
  return null;
}

function focusDishSection() {
  dishHighlight.value = true;
  dishSectionRef.value?.scrollIntoView?.({
    behavior: 'smooth',
    block: 'nearest',
  });
  setTimeout(() => {
    dishHighlight.value = false;
  }, 900);
}

function insertEmoji(emoji) {
  const textarea = contentInputRef.value;
  if (!textarea) {
    if (form.content.length + emoji.length <= 2000) {
      form.content += emoji;
    }
    return;
  }
  const start = textarea.selectionStart ?? form.content.length;
  const end = textarea.selectionEnd ?? form.content.length;
  const next = form.content.slice(0, start) + emoji + form.content.slice(end);
  if (next.length > 2000) {
    ElMessage.warning('正文最多 2000 字');
    return;
  }
  form.content = next;
  nextTick(() => {
    try {
      textarea.focus();
      const pos = start + emoji.length;
      textarea.setSelectionRange(pos, pos);
    } catch {
      // ignore in headless test DOMs
    }
  });
}

function cleanObjectUrls() {
  for (const item of formImages.value) {
    if (item.isBlob && item.previewUrl) {
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // 忽略
      }
    }
  }
}

watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      openedOwner = ownerId();
      operationEpoch++;
      editRevision.value = props.editPost?.contentRevision || null;
      conflict.value = false;
      editFailure.value = '';
      submitting.value = false;
      emojiOpen.value = false;
      requestId.value = crypto.randomUUID();
      submittedPayload = null;
      exitApproved = false;
      cleanObjectUrls();
      formImages.value = [];
      restoredDraft.value = false;
      draftStatus.value = '';
      draftMessage.value = '';
      linkedDish.value = props.initialData?.linkedDish || null;
      resetPollState(props.initialData?.poll || null);
      if (props.initialData) {
        form.title = props.initialData.title || '';
        form.content = props.initialData.content || '';
        if (
          props.initialData.images &&
          Array.isArray(props.initialData.images)
        ) {
          formImages.value = props.initialData.images.map((img, i) => {
            const url = typeof img === 'string' ? img : img.url;
            return {
              id: `init-${i}-${Date.now()}`,
              previewUrl: url,
              file: null,
              isBlob: false,
            };
          });
        }
      }
      if (!props.editPost) void restoreDraft();
    } else cancelExit();
  },
  { immediate: true },
);

onUnmounted(() => {
  operationEpoch++;
  cancelExit();
  cleanObjectUrls();
});

async function restoreDraft() {
  const owner = ownerId();
  const epoch = operationEpoch;
  if (!owner || props.editPost) return;
  if (
    props.initialData?.title ||
    props.initialData?.content ||
    props.initialData?.images?.length ||
    props.initialData?.poll
  )
    return;
  hydrating.value = true;
  try {
    const draft = await loadDraft(serviceOrigin, owner);
    if (!isCurrent(epoch, owner)) return;
    if (!draft || isBlankDraft(draft)) return;
    form.title = draft.title || '';
    form.content = draft.content || '';
    linkedDish.value = draft.linkedDish || null;
    if (draft.poll) {
      const normalized = normalizePollInput(draft.poll);
      if (normalized && normalized.question && normalized.options.length >= 2) {
        confirmedPoll.value = normalized;
        pollEditorOpen.value = false;
      } else if (normalized) {
        confirmedPoll.value = null;
        draftPollQuestion.value = normalized.question;
        draftPollOptions.value = [
          ...normalized.options,
          ...(normalized.options.length < 2
            ? Array(2 - normalized.options.length).fill('')
            : []),
        ];
        pollEditorOpen.value = true;
      }
    }
    cleanObjectUrls();
    formImages.value = (draft.images || []).map((image, index) => {
      if (image.blob) {
        const file =
          image.blob instanceof File
            ? image.blob
            : new File([image.blob], image.name || `draft-${index}.jpg`, {
                type: image.type || image.blob.type || 'image/jpeg',
              });
        return {
          id: image.id || `draft-${index}`,
          file,
          previewUrl: URL.createObjectURL(file),
          isBlob: true,
        };
      }
      return {
        id: image.id || `draft-url-${index}`,
        previewUrl: image.url,
        file: null,
        isBlob: false,
      };
    });
    restoredDraft.value = true;
    draftStatus.value = 'saved';
    draftMessage.value = '已恢复上次草稿';
  } catch {
    if (!isCurrent(epoch, owner)) return;
    draftStatus.value = 'error';
    draftMessage.value = '本机草稿读取失败，请检查浏览器存储';
  } finally {
    if (isCurrent(epoch, owner)) hydrating.value = false;
  }
}

async function saveNow() {
  const owner = openedOwner;
  const epoch = operationEpoch;
  if (!owner || props.editPost || !isCurrent(epoch, owner)) return false;
  const images = formImages.value
    .map((image, index) => {
      if (image.file)
        return {
          id: image.id || `image-${index}`,
          name: image.file.name || `image-${index}.jpg`,
          type: image.file.type || 'image/jpeg',
          size: image.file.size || 0,
          blob: image.file,
        };
      if (image.previewUrl)
        return { id: image.id || `url-${index}`, url: image.previewUrl };
      return null;
    })
    .filter(Boolean);
  const poll = currentDraftPoll();
  draftStatus.value = 'saving';
  try {
    if (
      isBlankDraft({ title: form.title, content: form.content, images, poll })
    ) {
      await deleteDraft(serviceOrigin, owner);
      return isCurrent(epoch, owner);
    }
    const saved = await saveDraft(serviceOrigin, owner, {
      title: form.title,
      content: form.content,
      linkedDish: linkedDish.value
        ? { id: linkedDish.value.id, name: linkedDish.value.name }
        : null,
      images,
      ...(poll ? { poll } : {}),
    });
    if (!isCurrent(epoch, owner)) return false;
    if (!saved) throw new Error('草稿未保存');
    draftStatus.value = 'saved';
    draftMessage.value = '草稿已保存到本机';
    return true;
  } catch {
    if (!isCurrent(epoch, owner)) return false;
    draftStatus.value = 'error';
    draftMessage.value = '草稿保存失败，请检查存储空间';
    return false;
  }
}

function hasDraftContent() {
  return (
    !isBlankDraft({
      ...form,
      images: formImages.value,
      poll: currentDraftPoll(),
    }) || Boolean(linkedDish.value)
  );
}
function cancelExit() {
  exitOpen.value = false;
  const resolve = pendingExit;
  pendingExit = null;
  resolve?.(false);
}
async function chooseExit(save) {
  if (savingExit.value || !pendingExit) return;
  savingExit.value = true;
  try {
    if (save && !(await saveNow())) return;
    if (openedOwner !== ownerId() || !props.modelValue) return;
    // No autosave occurs during editing: discard leaves the committed draft untouched.
    const resolve = pendingExit;
    pendingExit = null;
    exitApproved = true;
    exitOpen.value = false;
    resolve?.(true);
  } finally {
    savingExit.value = false;
  }
}
async function requestExit() {
  if (!props.modelValue || exitApproved) return true;
  if (submitting.value || hydrating.value || savingExit.value) return false;
  if (props.editPost) {
    try {
      await ElMessageBox.confirm(
        '关闭后本次未提交修改将丢弃，原帖不会改变。',
        '放弃本次修改？',
        {
          confirmButtonText: '放弃修改',
          cancelButtonText: '继续编辑',
        },
      );
      return true;
    } catch {
      return false;
    }
  }
  if (!hasDraftContent() && !restoredDraft.value) return true;
  if (pendingExit) return false;
  exitOpen.value = true;
  return new Promise((resolve) => {
    pendingExit = resolve;
  });
}
// The component also appears inside route-less previews/tests.
if (inject(matchedRouteKey, null)) {
  onBeforeRouteLeave(requestExit);
  onBeforeRouteUpdate(
    (to, from) => pageIdentity(to) === pageIdentity(from) || requestExit(),
  );
}
function beforeUnload(event) {
  if (!props.modelValue || exitApproved || props.editPost || !hasDraftContent())
    return;
  event.preventDefault();
  event.returnValue = '';
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload));
onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload));

async function handleBeforeClose(done) {
  if (await requestExit()) done();
}

async function discardDraft() {
  const owner = ownerId();
  if (owner) {
    try {
      await deleteDraft(serviceOrigin, owner);
    } catch {
      ElMessage.warning('草稿删除失败，请重试');
      return;
    }
  }
  form.title = '';
  form.content = '';
  linkedDish.value = null;
  resetPollState(null);
  cleanObjectUrls();
  formImages.value = [];
  restoredDraft.value = false;
  draftStatus.value = '';
  draftMessage.value = '';
}

function handleClose() {
  emit('update:modelValue', false);
}

function triggerFileInput() {
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
    fileInputRef.value.click();
  }
}

function addFiles(files) {
  if (!files || !files.length) return;
  const remaining = 9 - formImages.value.length;
  if (remaining <= 0) {
    ElMessage.warning('最多添加 9 张配图');
    return;
  }

  const selected = Array.from(files).slice(0, remaining);
  for (const file of selected) {
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      ElMessage.warning(`文件 ${file.name} 不是支持的图片格式`);
      continue;
    }
    if (file.size <= 0) {
      ElMessage.warning(`图片 ${file.name} 为空文件`);
      continue;
    }
    if (file.size > 50 * 1024 * 1024) {
      ElMessage.warning(`图片 ${file.name} 超过 50MB 限制`);
      continue;
    }

    let previewUrl;
    try {
      previewUrl = URL.createObjectURL(file);
    } catch {
      previewUrl = '';
    }

    formImages.value.push({
      id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl,
      isBlob: true,
    });
  }

  if (files.length > remaining) {
    ElMessage.info(`最多上传 9 张图片，已选取前 ${remaining} 张`);
  }
}

function handleFileSelect(e) {
  addFiles(e.target.files);
}

function handleFileDrop(e) {
  if (submitting.value) return;
  if (e.dataTransfer && e.dataTransfer.files) {
    addFiles(e.dataTransfer.files);
  }
}

function removeImage(index) {
  const removed = formImages.value.splice(index, 1)[0];
  if (removed?.isBlob && removed.previewUrl) {
    try {
      URL.revokeObjectURL(removed.previewUrl);
    } catch {
      // 忽略
    }
  }
}

async function resolveImageUrls(epoch, owner) {
  const urls = [];
  for (const item of formImages.value) {
    if (!isCurrent(epoch, owner))
      throw new Error('账号或页面已变化，请重新打开编辑器');
    if (item.file && !item.uploadedUrl) {
      const uploaded = await uploadImage(item.file);
      if (!uploaded?.imageUrl)
        throw new Error('图片上传未返回有效引用，请重试');
      if (!isCurrent(epoch, owner))
        throw new Error('账号或页面已变化，停止关联图片');
      item.uploadedUrl = uploaded.imageUrl;
    }
    urls.push(item.uploadedUrl || item.previewUrl);
  }
  return urls;
}

async function handleSubmit() {
  if (submitting.value || conflict.value || openedOwner !== ownerId()) return;
  if (pollEditorOpen.value) {
    const hasPartial =
      draftPollQuestion.value.trim() ||
      draftPollOptions.value.some((o) => o.trim());
    if (hasPartial) {
      if (!confirmPollEditor()) {
        ElMessage.warning(pollError.value || '请先完善或取消投票配置');
        return;
      }
    } else {
      cancelPollEditor();
    }
  }
  if (!form.title.trim()) {
    ElMessage.warning('请填写手账标题');
    return;
  }
  if (!form.content.trim()) {
    ElMessage.warning('请记录你的美食心得');
    return;
  }
  if (formImages.value.length === 0 && !canSubmitWithoutImages.value) {
    ElMessage.warning('请至少上传一张美食实拍图片（或附带投票）');
    return;
  }

  if (form.title.trim().length > 50 || form.content.trim().length > 2000) {
    ElMessage.warning('标题最多50字，正文最多2000字');
    return;
  }
  submitting.value = true;
  const epoch = operationEpoch,
    owner = openedOwner;
  editFailure.value = '';
  try {
    const dishId = linkedDish.value?.id;
    const finalImageUrls = await resolveImageUrls(epoch, owner);
    if (!isCurrent(epoch, owner)) return;

    const pollPayload = confirmedPoll.value
      ? {
          question: confirmedPoll.value.question,
          options: [...confirmedPoll.value.options],
        }
      : null;

    const payloadKey = JSON.stringify([
      form.title.trim(),
      form.content.trim(),
      finalImageUrls,
      dishId,
      pollPayload,
    ]);
    if (submittedPayload && submittedPayload !== payloadKey) {
      requestId.value = crypto.randomUUID();
    }
    submittedPayload = payloadKey;
    const payload = {
      clientRequestId: requestId.value,
      title: form.title.trim(),
      content: form.content.trim(),
      images: finalImageUrls,
      ...(dishId ? { dishId } : {}),
      ...(pollPayload
        ? { poll: pollPayload }
        : props.editPost?.poll && !isPollLocked.value
          ? { poll: null }
          : {}),
    };
    const post = props.editPost
      ? await editCommunityPost(props.editPost.id, {
          ...payload,
          expectedRevision: editRevision.value,
        })
      : await createCommunityPost(payload);
    if (!isCurrent(epoch, owner)) return;

    ElMessage.success({
      message: props.editPost
        ? post.changed === false
          ? '内容未变化，原帖保持当前状态。'
          : '修改已提交，原帖暂时隐藏，审核通过后重新公开。'
        : '发帖成功！内容已提交审核，审核通过后将在社区公开展示。',
      duration: 3500,
    });

    // 只有服务器确认成功后清理本机草稿；清理失败不影响发帖结果。
    exitApproved = true;
    if (!props.editPost && owner)
      await deleteDraft(serviceOrigin, owner).catch(() => {});

    // 重置并关闭
    form.title = '';
    form.content = '';
    resetPollState(null);
    cleanObjectUrls();
    formImages.value = [];
    restoredDraft.value = false;
    draftStatus.value = '';

    emit(props.editPost ? 'edited' : 'created', post);
    emit('update:modelValue', false);
  } catch (error) {
    if (!isCurrent(epoch, owner)) return;
    conflict.value = error.bizCode === 'POST_EDIT_CONFLICT';
    editFailure.value = error.message || '提交失败，请稍后重试';
    ElMessage.error(editFailure.value);
  } finally {
    if (isCurrent(epoch, owner)) submitting.value = false;
  }
}

async function reloadEdit() {
  if (!props.editPost || submitting.value) return;
  try {
    await ElMessageBox.confirm(
      '重新读取会替换本次未提交内容，请先复制需要保留的文字。',
      '读取最新帖子？',
      { confirmButtonText: '读取', cancelButtonText: '继续编辑' },
    );
  } catch {
    return;
  }
  const epoch = operationEpoch,
    owner = openedOwner;
  submitting.value = true;
  try {
    const latest = await fetchCommunityPostDetail(props.editPost.id);
    if (!isCurrent(epoch, owner)) return;
    if (latest.userId !== owner) throw new Error('帖子不属于当前账号');
    form.title = latest.title;
    form.content = latest.content;
    linkedDish.value = latest.linkedDish || null;
    resetPollState(latest.poll || null);
    cleanObjectUrls();
    formImages.value = latest.images.map((image, index) => ({
      id: 'latest-' + index,
      previewUrl: image.url,
      file: null,
      isBlob: false,
    }));
    editRevision.value = latest.contentRevision;
    requestId.value = crypto.randomUUID();
    submittedPayload = null;
    conflict.value = false;
    editFailure.value = '';
  } catch (error) {
    if (isCurrent(epoch, owner))
      editFailure.value = error.message || '读取失败';
  } finally {
    if (isCurrent(epoch, owner)) submitting.value = false;
  }
}
watch(
  () => auth.user?.id,
  () => {
    operationEpoch++;
    cancelExit();
    submitting.value = false;
    if (props.modelValue) emit('update:modelValue', false);
  },
);
</script>

<template>
  <ElDialog
    :model-value="modelValue"
    class="post-create-dialog"
    destroy-on-close
    append-to-body
    :width="'min(560px, 94vw)'"
    :style="{ boxSizing: 'border-box', maxWidth: 'calc(100% - 32px)' }"
    :show-close="true"
    :before-close="handleBeforeClose"
    @close="handleClose"
  >
    <template #header>
      <div class="post-dialog-header">
        <span class="washi-tape" aria-hidden="true"></span>
        <div class="header-main">
          <span class="header-stamp">食记</span>
          <h2 class="header-title">
            {{ editPost ? '修改食记' : '写一页美食手账' }}
          </h2>
          <img
            src="@/assets/images/decoration02/B/stickers/B_green-tape-strip.png"
            alt=""
            class="header-tape-accent"
            aria-hidden="true"
          />
        </div>
      </div>
    </template>

    <form class="post-create-form" @submit.prevent="handleSubmit">
      <div v-if="!editPost" class="composer-notice-bar">
        <span class="composer-notice-bar__dot" aria-hidden="true"></span>
        <span>发帖提示：请文明分享真实的校园美食体验，内容经审核后公开</span>
      </div>
      <p v-if="editPost" class="post-edit-warning">
        提交修改后整帖暂时隐藏，审核通过再公开；原点赞、评论、收藏和浏览记录保留，发布时间不变。转发来源与已过审投票不可修改。
      </p>
      <p v-if="editFailure" class="composer-error" role="alert">
        {{ editFailure }}
      </p>
      <button
        v-if="conflict"
        type="button"
        class="composer-reload-btn"
        :disabled="submitting"
        @click="reloadEdit"
      >
        读取最新帖子（替换本次输入）
      </button>
      <div v-if="restoredDraft" class="post-draft-banner" role="status">
        <span>已恢复上次未发布的草稿。</span>
        <button type="button" @click="restoredDraft = false">继续编辑</button>
        <button
          type="button"
          class="post-draft-banner__danger"
          @click="discardDraft"
        >
          放弃草稿
        </button>
      </div>
      <p
        v-if="draftMessage"
        class="post-draft-status"
        :class="{ 'is-error': draftStatus === 'error' }"
        role="status"
      >
        {{ draftStatus === 'saving' ? '正在保存草稿…' : draftMessage }}
      </p>

      <!-- 顶部图片区：图一风格的方格添加 + 缩略图流 -->
      <div class="composer-media-section">
        <input
          ref="fileInputRef"
          type="file"
          accept="image/jpeg,image/png"
          multiple
          class="hidden-file-input"
          :disabled="
            hydrating ||
            savingExit ||
            submitting ||
            conflict ||
            formImages.length >= 9
          "
          @change="handleFileSelect"
        />

        <div
          class="post-photo-grid"
          :class="{ 'is-empty': formImages.length === 0 }"
        >
          <div
            v-for="(img, idx) in formImages"
            :key="img.id || idx"
            class="photo-card"
          >
            <img :src="img.previewUrl" alt="实拍预览" />
            <button
              v-if="idx > 0"
              type="button"
              class="photo-card__move"
              :disabled="hydrating || savingExit || submitting || conflict"
              aria-label="将此图前移"
              @click="
                [formImages[idx - 1], formImages[idx]] = [
                  formImages[idx],
                  formImages[idx - 1],
                ]
              "
            >
              前移
            </button>
            <span v-if="idx === 0" class="photo-card__cover-badge">封面</span>
            <button
              type="button"
              class="photo-card__remove-btn"
              title="移除此图"
              :disabled="hydrating || savingExit || submitting || conflict"
              @click="removeImage(idx)"
            >
              ×
            </button>
          </div>

          <button
            v-if="formImages.length < 9"
            type="button"
            class="photo-upload-trigger"
            :class="{ 'is-empty': formImages.length === 0 }"
            :disabled="hydrating || savingExit || submitting || conflict"
            @click="triggerFileInput"
            @dragover.prevent
            @drop.prevent="handleFileDrop"
          >
            <span class="photo-upload-trigger__tile" aria-hidden="true"
              >＋</span
            >
            <span v-if="formImages.length === 0" class="upload-guide">
              <span class="upload-main-text">点击或拖拽上传实拍照片</span>
              <span class="upload-sub-text">{{
                confirmedPoll
                  ? '已附投票，配图可选（支持 JPG/PNG，最多 9 张）'
                  : '支持 JPG、PNG，最多 9 张（首张为封面）'
              }}</span>
            </span>
            <span v-else class="upload-add-more">
              {{ formImages.length }}/9
            </span>
          </button>
        </div>
      </div>

      <!-- 中部无压迫感写作区：标题 + 展开说说 -->
      <div class="composer-writing-box">
        <div class="composer-title-row">
          <input
            id="post-title"
            v-model="form.title"
            type="text"
            class="composer-title-input"
            placeholder="给手账起个标题（如：学一瓦罐汤绝绝子）"
            aria-label="手账标题"
            maxlength="50"
            :disabled="hydrating || savingExit || submitting || conflict"
          />
          <span class="char-count">{{ form.title.length }}/50</span>
        </div>
        <textarea
          id="post-content"
          ref="contentInputRef"
          v-model="form.content"
          rows="5"
          class="composer-body-textarea"
          placeholder="展开说说档口位置、推荐吃法、真实口感或排队情况..."
          aria-label="美食心得正文"
          maxlength="2000"
          :disabled="hydrating || savingExit || submitting || conflict"
        ></textarea>
        <div class="composer-body-foot">
          <span class="char-count">{{ form.content.length }}/2000</span>
        </div>
      </div>

      <!-- 中间工具栏：# 关联菜品 | 投票 | 表情 -->
      <div class="composer-toolbar" role="toolbar" aria-label="发帖工具栏">
        <div class="composer-toolbar__left">
          <button
            type="button"
            class="composer-tool-btn"
            :class="{ 'is-active': Boolean(linkedDish) }"
            :disabled="hydrating || savingExit || submitting || conflict"
            @click="focusDishSection"
          >
            <AppIcon name="hash" class="composer-tool-btn__icon" />
            <span>{{ linkedDish ? linkedDish.name : '关联菜品' }}</span>
          </button>

          <button
            type="button"
            class="composer-tool-btn composer-tool-btn--poll"
            :class="{
              'is-active': pollEditorOpen || Boolean(confirmedPoll),
            }"
            :aria-expanded="pollEditorOpen"
            :disabled="
              hydrating ||
              savingExit ||
              submitting ||
              conflict ||
              isPollLocked ||
              Boolean(editPost?.repostOfId)
            "
            @click="togglePollEditor"
          >
            <AppIcon name="poll" class="composer-tool-btn__icon" />
            <span>{{
              isPollLocked
                ? '投票已锁定'
                : confirmedPoll && !pollEditorOpen
                  ? '编辑投票'
                  : '投票'
            }}</span>
          </button>
        </div>

        <button
          type="button"
          class="composer-tool-btn"
          :class="{ 'is-active': emojiOpen }"
          :aria-expanded="emojiOpen"
          :disabled="hydrating || savingExit || submitting || conflict"
          @click="emojiOpen = !emojiOpen"
        >
          <AppIcon name="smile" class="composer-tool-btn__icon" />
          <span>表情</span>
        </button>
      </div>

      <!-- 快捷表情选择面板 -->
      <div
        v-if="emojiOpen"
        class="composer-emoji-drawer"
        role="region"
        aria-label="常用表情"
      >
        <button
          v-for="emoji in QUICK_EMOJIS"
          :key="emoji"
          type="button"
          class="composer-emoji-item"
          :aria-label="`插入表情 ${emoji}`"
          @click="insertEmoji(emoji)"
        >
          {{ emoji }}
        </button>
      </div>

      <!-- 图二：点击「投票」后展开的「发起投票」面板 -->
      <section
        v-if="pollEditorOpen"
        class="poll-composer-card"
        aria-label="发起投票"
      >
        <div class="poll-composer-card__head">
          <span class="poll-composer-card__title">发起投票</span>
          <span class="poll-composer-card__hint">单选 · 2–6 个选项</span>
        </div>

        <input
          v-model="draftPollQuestion"
          type="text"
          class="poll-composer-card__input"
          placeholder="投票主题（如：今天中午吃哪家）"
          aria-label="投票主题"
          maxlength="60"
        />

        <div class="poll-composer-card__options">
          <div
            v-for="(_, idx) in draftPollOptions"
            :key="idx"
            class="poll-composer-card__option-row"
          >
            <input
              v-model="draftPollOptions[idx]"
              type="text"
              class="poll-composer-card__input"
              :placeholder="`选项${idx + 1}`"
              :aria-label="`选项${idx + 1}`"
              maxlength="40"
            />
            <button
              v-if="draftPollOptions.length > 2"
              type="button"
              class="poll-composer-card__remove"
              :aria-label="`移除选项${idx + 1}`"
              @click="removePollOption(idx)"
            >
              ×
            </button>
          </div>
        </div>

        <button
          v-if="draftPollOptions.length < MAX_POLL_OPTIONS"
          type="button"
          class="poll-composer-card__add"
          @click="addPollOption"
        >
          + 添加选项
        </button>

        <p v-if="pollError" class="poll-composer-card__error" role="alert">
          {{ pollError }}
        </p>

        <div class="poll-composer-card__footer">
          <button
            type="button"
            class="poll-composer-card__btn poll-composer-card__btn--cancel"
            @click="cancelPollEditor"
          >
            取消
          </button>
          <button
            type="button"
            class="poll-composer-card__btn poll-composer-card__btn--done"
            @click="confirmPollEditor"
          >
            完成
          </button>
        </div>
      </section>

      <!-- 已完成的投票摘要卡片 -->
      <section
        v-else-if="confirmedPoll"
        class="poll-summary-card"
        aria-label="已附投票摘要"
      >
        <div class="poll-summary-card__head">
          <span class="poll-summary-card__badge">
            <AppIcon name="poll" class="poll-summary-card__icon" />
            已添加投票
          </span>
          <span v-if="isPollLocked" class="poll-summary-card__locked">
            过审后已锁定，不可修改
          </span>
          <div v-else class="poll-summary-card__actions">
            <button type="button" @click="openPollEditor">修改</button>
            <button
              type="button"
              class="is-danger"
              @click="removeConfirmedPoll"
            >
              移除
            </button>
          </div>
        </div>
        <p class="poll-summary-card__question">{{ confirmedPoll.question }}</p>
        <div class="poll-summary-card__chips">
          <span
            v-for="(opt, idx) in confirmedPoll.options"
            :key="idx"
            class="poll-summary-card__chip"
          >
            {{ opt }}
          </span>
        </div>
      </section>

      <!-- 分组卡片区：关联菜品 + 审核提示 -->
      <div
        ref="dishSectionRef"
        class="composer-settings-card"
        :class="{ 'is-highlighted': dishHighlight }"
      >
        <DishPicker
          v-if="modelValue"
          v-model="linkedDish"
          :disabled="hydrating || savingExit || submitting || conflict"
        />
      </div>

      <!-- 操作按钮 -->
      <div class="post-create-form__actions">
        <button
          type="button"
          class="post-btn post-btn--cancel"
          :disabled="submitting"
          @click="handleBeforeClose(handleClose)"
        >
          取消
        </button>
        <button
          type="submit"
          class="post-btn post-btn--submit"
          :disabled="
            submitting ||
            conflict ||
            (formImages.length === 0 && !canSubmitWithoutImages)
          "
        >
          <span v-if="submitting">正在提交…</span>
          <span v-else>{{ editPost ? '提交修改并重新审核' : '立即发布' }}</span>
        </button>
      </div>
    </form>
  </ElDialog>
  <ElDialog
    v-if="exitOpen"
    :model-value="exitOpen"
    title="保存草稿？"
    append-to-body
    width="min(420px, 94vw)"
    :close-on-click-modal="false"
    :close-on-press-escape="!savingExit"
    :show-close="!savingExit"
    :before-close="
      () => {
        if (!savingExit) cancelExit();
      }
    "
  >
    <p>不保存只放弃本次修改，原草稿仍保留。</p>
    <p v-if="draftStatus === 'error'" role="alert">{{ draftMessage }}</p>
    <div class="draft-exit-actions">
      <button type="button" :disabled="savingExit" @click="cancelExit">
        继续编辑
      </button>
      <button type="button" :disabled="savingExit" @click="chooseExit(false)">
        不保存
      </button>
      <button type="button" :disabled="savingExit" @click="chooseExit(true)">
        {{ savingExit ? '正在保存…' : '保存草稿' }}
      </button>
    </div>
  </ElDialog>
</template>

<style scoped lang="scss">
.draft-exit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  button {
    min-height: 44px;
    padding: 8px 14px;
    border: 1px solid var(--ft-color-border);
    border-radius: 12px;
    background: var(--zine-paper-card);
    color: var(--ft-color-text);
    font: inherit;
    cursor: pointer;
  }
  button:last-child {
    background: var(--ft-color-primary);
    border-color: var(--ft-color-primary);
    color: #fff5f2;
  }
}

.post-dialog-header {
  position: relative;
  padding: 20px 22px 14px;
  background: var(--zine-paper-card-alt);
  border-bottom: 1px dashed var(--ft-color-border);

  .washi-tape {
    position: absolute;
    top: -10px;
    left: 42px;
    width: 78px;
    height: 18px;
    background: rgb(213 180 144 / 70%);
    box-shadow: 0 1px 2px rgb(0 0 0 / 10%);
    transform: rotate(-2deg);
    pointer-events: none;
  }

  .header-main {
    display: flex;
    align-items: center;
    gap: 10px;
    position: relative;
  }

  .header-tape-accent {
    width: 44px;
    height: auto;
    opacity: 0.82;
    transform: rotate(8deg);
    pointer-events: none;
    margin-left: auto;
  }

  .header-stamp {
    display: inline-block;
    padding: 2px 7px;
    border: 1.5px solid var(--ft-color-primary);
    border-radius: 4px;
    color: var(--ft-color-primary);
    font-size: 12px;
    font-weight: 900;
    line-height: 1.2;
    transform: rotate(-3deg);
    background: rgb(201 52 30 / 6%);
  }

  .header-title {
    margin: 0;
    font-family: var(--ft-font-family-title);
    font-size: 20px;
    font-weight: 900;
    color: var(--ft-color-secondary);
    letter-spacing: 0.4px;
    white-space: nowrap;
    flex-shrink: 0;
  }
}

.post-create-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.composer-notice-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: var(--ft-radius-md);
  background: var(--zine-paper-card-alt);
  border: 1px solid var(--ft-border-subtle);
  color: var(--ft-color-warning-text);
  font-size: 12px;
  line-height: 1.45;

  &__dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ft-color-primary);
    flex: none;
  }
}

.post-edit-warning,
.composer-error {
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--ft-radius-sm);
  font-size: 12px;
  line-height: 1.5;
  background: var(--zine-stamp-red-soft);
  color: var(--ft-color-danger);
}

.composer-reload-btn {
  align-self: flex-start;
  min-height: 40px;
  padding: 6px 14px;
  border-radius: var(--ft-radius-pill);
  border: 1px solid var(--ft-color-primary);
  background: transparent;
  color: var(--ft-color-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.post-draft-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--ft-radius-md);
  border: 1px dashed var(--ft-color-secondary);
  background: rgb(201 52 30 / 6%);
  font-size: var(--ft-font-size-sm);

  button {
    border: 0;
    background: transparent;
    color: var(--ft-color-primary);
    cursor: pointer;
    text-decoration: underline;
    font: inherit;
  }

  &__danger {
    color: var(--ft-color-danger) !important;
  }
}

.post-draft-status {
  margin: 0;
  color: var(--ft-color-text-muted);
  font-size: var(--ft-font-size-sm);

  &.is-error {
    color: var(--ft-color-danger);
  }
}

.hidden-file-input {
  display: none;
}

.composer-media-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.post-photo-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;

  &.is-empty {
    display: block;
  }
}

.photo-card {
  position: relative;
  width: 92px;
  height: 92px;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--ft-color-border);
  background: var(--ft-color-surface);

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  &__cover-badge {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    background: rgb(201 52 30 / 88%);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    text-align: center;
    line-height: 18px;
  }

  &__move {
    position: absolute;
    bottom: 20px;
    left: 4px;
    min-height: 24px;
    padding: 2px 6px;
    border-radius: 6px;
    border: 1px solid rgb(255 255 255 / 70%);
    background: rgb(0 0 0 / 62%);
    color: #fff;
    font-size: 10px;
    cursor: pointer;
  }

  &__remove-btn {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: rgb(0 0 0 / 65%);
    color: #fff;
    border: 1px solid #fff;
    font-size: 14px;
    line-height: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
}

.photo-upload-trigger {
  width: 92px;
  height: 92px;
  border: 1.5px dashed var(--ft-color-border);
  border-radius: 12px;
  background: var(--ft-color-surface);
  color: var(--ft-color-text-muted);
  cursor: pointer;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px;
  font: inherit;
  transition:
    border-color var(--ft-transition-fast),
    background-color var(--ft-transition-fast);

  &:hover:not(:disabled) {
    border-color: var(--ft-color-primary);
    background: var(--zine-paper-card-alt);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &__tile {
    font-size: 26px;
    font-weight: 400;
    line-height: 1;
    color: var(--ft-color-text-muted);
  }

  &.is-empty {
    width: 100%;
    height: auto;
    flex-direction: row;
    justify-content: flex-start;
    gap: 12px;
    padding: 8px;
    border: 0;
    background: transparent;
    text-align: left;

    .photo-upload-trigger__tile {
      width: 88px;
      height: 88px;
      flex: none;
      border-radius: 12px;
      border: 1.5px dashed var(--ft-color-border);
      background: var(--ft-color-surface);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
    }

    &:hover:not(:disabled) .photo-upload-trigger__tile {
      border-color: var(--ft-color-primary);
      color: var(--ft-color-primary);
      background: var(--zine-paper-card-alt);
    }
  }

  .upload-guide {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .upload-main-text {
    font-size: 13px;
    font-weight: 700;
    color: var(--ft-color-text);
  }

  .upload-sub-text {
    font-size: 12px;
    color: var(--ft-color-text-muted);
    line-height: 1.4;
  }

  .upload-add-more {
    font-size: 11px;
    font-weight: 700;
  }
}

.composer-writing-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 2px 0;
}

.composer-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid var(--ft-border-subtle);
  padding-bottom: 8px;
}

.composer-title-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--ft-color-text);
  font: inherit;
  font-size: 16px;
  font-weight: 700;
  outline: none;

  &::placeholder {
    color: var(--ft-color-text-muted);
    font-weight: 500;
    opacity: 0.78;
  }
}

.composer-body-textarea {
  width: 100%;
  box-sizing: border-box;
  border: 0;
  background: transparent;
  color: var(--ft-color-text);
  font: inherit;
  font-size: 15px;
  line-height: 1.6;
  resize: vertical;
  min-height: 108px;
  padding: 6px 0 0;
  outline: none;

  &::placeholder {
    color: var(--ft-color-text-muted);
    opacity: 0.78;
  }
}

.composer-body-foot {
  display: flex;
  justify-content: flex-end;
}

.char-count {
  flex: none;
  font-size: 12px;
  color: var(--ft-color-text-muted);
}

.composer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--ft-border-subtle);
  border-bottom: 1px solid var(--ft-border-subtle);

  &__left {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
}

.composer-tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 36px;
  padding: 6px 10px;
  border: 0;
  border-radius: var(--ft-radius-pill);
  background: transparent;
  color: var(--ft-color-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color var(--ft-transition-fast),
    color var(--ft-transition-fast);

  &__icon {
    width: 16px;
    height: 16px;
  }

  &:hover:not(:disabled) {
    background: var(--ft-color-surface-ink);
  }

  &.is-active {
    background: var(--zine-stamp-blue-soft);
    color: var(--zine-stamp-blue);
  }

  &--poll.is-active {
    background: rgb(201 52 30 / 12%);
    color: var(--ft-color-primary);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.composer-emoji-drawer {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
  gap: 6px;
  padding: 10px;
  border-radius: var(--ft-radius-md);
  background: var(--ft-color-surface);
  border: 1px solid var(--ft-border-subtle);
}

.composer-emoji-item {
  min-height: 38px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;

  &:hover {
    background: var(--zine-paper-card-alt);
  }
}

.poll-composer-card {
  padding: 14px;
  border-radius: 14px;
  background: var(--ft-color-surface);
  border: 1px solid var(--ft-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  &__title {
    font-size: 14px;
    font-weight: 700;
    color: var(--ft-color-text);
  }

  &__hint {
    font-size: 12px;
    color: var(--ft-color-text-muted);
  }

  &__options {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  &__option-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  &__input {
    width: 100%;
    box-sizing: border-box;
    min-height: 42px;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid var(--ft-color-border);
    background: var(--zine-paper-card);
    color: var(--ft-color-text);
    font: inherit;
    font-size: 14px;
    outline: none;

    &:focus {
      border-color: var(--ft-color-primary);
    }

    &::placeholder {
      color: var(--ft-color-text-muted);
      opacity: 0.75;
    }
  }

  &__remove {
    flex: none;
    width: 34px;
    height: 34px;
    border: 1px solid var(--ft-color-border);
    border-radius: 50%;
    background: var(--zine-paper-card);
    color: var(--ft-color-text-muted);
    font-size: 16px;
    cursor: pointer;
  }

  &__add {
    align-self: flex-start;
    border: 0;
    padding: 4px 2px;
    background: transparent;
    color: var(--ft-color-primary);
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }

  &__error {
    margin: 0;
    font-size: 12px;
    color: var(--ft-color-danger);
  }

  &__footer {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-top: 2px;
  }

  &__btn {
    min-height: 42px;
    border-radius: 999px;
    font: inherit;
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;

    &--cancel {
      border: 1px solid var(--ft-color-border);
      background: var(--ft-color-surface-ink);
      color: var(--ft-color-text);
    }

    &--done {
      border: 0;
      background: var(--ft-color-primary);
      color: #fff8f5;
    }
  }
}

.poll-summary-card {
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--zine-paper-card-alt);
  border: 1px solid var(--ft-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 700;
    color: var(--ft-color-primary);
  }

  &__icon {
    width: 14px;
    height: 14px;
  }

  &__locked {
    font-size: 12px;
    color: var(--ft-color-text-muted);
  }

  &__actions {
    display: flex;
    gap: 10px;

    button {
      border: 0;
      padding: 2px 4px;
      background: transparent;
      color: var(--zine-stamp-blue);
      font: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;

      &.is-danger {
        color: var(--ft-color-danger);
      }
    }
  }

  &__question {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--ft-color-text);
  }

  &__chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  &__chip {
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--zine-paper-card);
    border: 1px solid var(--ft-border-subtle);
    font-size: 12px;
    color: var(--ft-color-text-muted);
  }
}

.composer-settings-card {
  border-radius: 14px;
  transition: box-shadow 220ms ease;

  &.is-highlighted {
    box-shadow: 0 0 0 2px var(--ft-color-primary);
  }
}

.post-create-form__actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 2px;
}

.post-btn {
  min-height: 44px;
  padding: 10px 18px;
  border-radius: 999px;
  font: inherit;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  transition: all var(--ft-transition-fast);

  &--cancel {
    flex: 0 0 auto;
    background: var(--ft-color-surface-ink);
    border: 1px solid var(--ft-color-border);
    color: var(--ft-color-text-muted);

    &:hover:not(:disabled) {
      background: var(--zine-paper-card-alt);
      color: var(--ft-color-text);
    }
  }

  &--submit {
    flex: 1;
    background: var(--ft-color-primary);
    border: 1px solid var(--ft-color-primary);
    color: #fff8f5;
    box-shadow: 0 3px 10px rgb(201 52 30 / 22%);

    &:hover:not(:disabled) {
      background: var(--ft-color-primary-strong);
      border-color: var(--ft-color-primary-strong);
    }

    &:disabled {
      opacity: 0.55;
      cursor: not-allowed;
      box-shadow: none;
    }
  }
}
</style>

<style lang="scss">
.el-dialog.post-create-dialog {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 32px);
  margin: 16px auto !important;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--ft-border-subtle);
  border-radius: var(--ft-radius-lg, 16px);
  background: var(--zine-paper-card);
  box-shadow: 0 18px 46px rgb(24 14 8 / 22%);

  > .el-dialog__header {
    flex-shrink: 0;
    margin: 0;
    padding: 0;
  }
  > .el-dialog__body {
    min-height: 0;
    overflow-y: auto;
    padding: 16px 18px 20px;
    background: var(--zine-paper-card);
  }
  > .el-dialog__header .el-dialog__headerbtn {
    top: 2px;
    right: 2px;
    width: 44px;
    height: 44px;
  }
}
@media (max-width: 360px) {
  .el-dialog.post-create-dialog .header-tape-accent {
    display: none;
  }
  .el-dialog.post-create-dialog .header-stamp {
    white-space: nowrap;
    flex-shrink: 0;
  }
  .el-dialog.post-create-dialog .post-btn--cancel {
    min-width: 64px;
    white-space: nowrap;
  }
}
</style>
