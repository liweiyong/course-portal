# -*- coding: utf-8 -*-
"""生成 Excel 导入模板与初始加密账号表（仅使用 Python 标准库）。"""
import hashlib
import json
import os
import secrets
import zipfile
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TPL = os.path.join(ROOT, "assets", "template", "学员账号导入模板.xlsx")
ACC = os.path.join(ROOT, "data", "accounts.js")


def esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def cell(ref, value, style=0):
    v = esc(value)
    if style:
        return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t>{v}</t></is></c>'
    return f'<c r="{ref}" t="inlineStr"><is><t>{v}</t></is></c>'


def make_xlsx(path):
    headers = ["用户名", "密码", "姓名", "班级", "角色", "备注"]
    example = ["示例_zhangsan", "Example@2026", "张三（示例）",
               "2026级软件技术1班", "student", "示例行，导入时自动跳过"]
    rows = [headers, example]
    sheet_rows = []
    for i, row in enumerate(rows, start=1):
        cells = "".join(
            cell(f"{chr(65 + j)}{i}", val, 1 if i == 1 else 0)
            for j, val in enumerate(row)
        )
        sheet_rows.append(f'<row r="{i}">{cells}</row>')
    sheet = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<cols>'
        '<col min="1" max="1" width="20" customWidth="1"/>'
        '<col min="2" max="2" width="20" customWidth="1"/>'
        '<col min="3" max="3" width="16" customWidth="1"/>'
        '<col min="4" max="4" width="24" customWidth="1"/>'
        '<col min="5" max="5" width="12" customWidth="1"/>'
        '<col min="6" max="6" width="30" customWidth="1"/>'
        '</cols>'
        '<sheetData>' + "".join(sheet_rows) + '</sheetData>'
        '</worksheet>'
    )
    styles = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
        '</fonts>'
        '<fills count="3">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/><bgColor indexed="64"/></patternFill></fill>'
        '</fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'
        '</cellXfs>'
        '</styleSheet>'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        '</Relationships>'
    )
    workbook = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="学员账号" sheetId="1" r:id="rId1"/></sheets>'
        '</workbook>'
    )
    wb_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        '</Relationships>'
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        z.writestr("xl/worksheets/sheet1.xml", sheet)
        z.writestr("xl/styles.xml", styles)


def digest(app_salt, username, user_salt, password):
    raw = f"{app_salt}|{username}|{user_salt}|{password}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def make_accounts(path):
    app_salt = secrets.token_hex(16)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    username = "student"
    password = "PyJavaHarmony@2026"
    user_salt = secrets.token_hex(16)
    data = {
        "version": 1,
        "appSalt": app_salt,
        "updatedAt": now,
        "accounts": [{
            "u": username,
            "s": user_salt,
            "h": digest(app_salt, username, user_salt, password),
            "n": "体验学员",
            "c": "演示班级",
            "r": "student",
            "t": now,
        }],
    }
    with open(path, "w", encoding="utf-8") as f:
        f.write("/* 学员加密账号表：由管理员后台通过 Excel 模板导入生成，勿手工编辑明文密码 */\n")
        f.write("window.PORTAL_ACCOUNTS = ")
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write(";\n")


if __name__ == "__main__":
    os.makedirs(os.path.dirname(TPL), exist_ok=True)
    os.makedirs(os.path.dirname(ACC), exist_ok=True)
    make_xlsx(TPL)
    print("template:", TPL, os.path.getsize(TPL), "bytes")
    if not os.path.exists(ACC):
        make_accounts(ACC)
        print("accounts:", ACC)
    else:
        print("accounts exists, kept:", ACC)
