import React from 'react'
import { Alert, Button, Checkbox, Input, InputNumber, Modal } from 'antd'
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons'
import { sendUiMessage } from '../ui-api'

export function GeneratorDialog({ model, actions }) {
  const {
    generatorOpen,
    compact,
    busy,
    error,
    notice,
    generatorLength,
    generatorOptions,
    generatedPassword,
    snapshot
  } = model
  const { setGeneratorOpen, copyGeneratedPassword, useGeneratedPassword, changeGenerator, run, setSnapshot } = actions
  return (
    <Modal
      className="generator-modal"
      open={generatorOpen}
      title="安全随机密码"
      okText={compact ? '复制密码' : '填入账号表单'}
      confirmLoading={busy}
      cancelText="关闭"
      onCancel={() => setGeneratorOpen(false)}
      onOk={compact ? copyGeneratedPassword : useGeneratedPassword}
    >
      {error && <Alert type="error" showIcon message={error} />}
      {notice && <Alert type="success" showIcon message={notice} />}
      <label className="modal-field-label" htmlFor="generator-length">
        密码长度
      </label>
      <InputNumber
        id="generator-length"
        min={8}
        max={128}
        precision={0}
        value={generatorLength}
        onChange={(value) => changeGenerator({ length: Math.max(8, Math.min(128, value || 20)) })}
      />
      <div className="generator-options">
        {[
          ['uppercase', '大写字母'],
          ['lowercase', '小写字母'],
          ['numbers', '数字'],
          ['symbols', '符号'],
          ['excludeAmbiguous', '排除易混淆字符']
        ].map(([field, label]) => (
          <Checkbox
            key={field}
            checked={generatorOptions[field]}
            onChange={(event) => changeGenerator({ [field]: event.target.checked })}
          >
            {label}
          </Checkbox>
        ))}
      </div>
      <label className="modal-field-label" htmlFor="generated-password">
        生成结果
      </label>
      <Input.Password id="generated-password" readOnly value={generatedPassword} visibilityToggle />
      <div className="modal-inline-actions">
        <Button icon={<ReloadOutlined />} onClick={() => changeGenerator({})}>
          重新生成
        </Button>
        {!compact && (
          <Button icon={<CopyOutlined />} onClick={copyGeneratedPassword}>
            复制
          </Button>
        )}
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const preferences = await sendUiMessage('SAVE_PREFERENCES', {
                generator: { ...generatorOptions, length: generatorLength }
              })
              setSnapshot((current) => ({ ...current, preferences }))
            }, '已记住生成选项')
          }
        >
          记住选项
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            run(async () => {
              await sendUiMessage('GENERATE_ON_PAGE', {
                password: generatedPassword,
                tabId: snapshot.tab?.id,
                pageUrl: snapshot.tab?.url
              })
            }, '已将生成的密码填入网页')
          }
        >
          填入网页
        </Button>
      </div>
    </Modal>
  )
}
